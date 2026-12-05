// Presentation feedback: impact FOV punch, camera trauma, and damage vignette.
// Automatic feedback never owns simulation time. Contact/fragment storms must not
// slow flight, and simulation progress must not depend on this render timer draining.
//
// DESIGN (cooperates with the rest of the engine, never fights it):
//   - Explicit pause and player Focus remain owned by their gameplay/lifecycle systems.
//   - The FOV punch is a transient additive offset on the chase camera's fov, eased back. We reach
//     the camera via state.render.camera (a PerspectiveCamera) and restore its projection matrix.
//   - The damage vignette is a pooled DOM radial gradient that flashes on heavy player hits and
//     snaps off — the directional-hit indicator work is a separate concern; this is pure *punch*.
//     Its accessibility profile (resolveDamageVignetteProfile) stretches it, never deletes it:
//     Reduce flashing swells and holds a softer wash instead of re-strobing it under fire.
//   - The vestibular punch is gated on state.settings.video.motionReduce: vestibular-sensitive
//     players get the audio/number feedback and a softened edge wash with the shake/zoom
//     suppressed. Accessibility is
//     table stakes (V2 §9, §12). Default OFF (motionReduce=false) so the punch is felt by default.
//
// This is a render-phase system (no sim update). Driven from registry.renderUpdate -> feel.frame().
// All event subscriptions are registered in init; frame() integrates the timers.
import { damp } from '../core/math.js';
import {
  createTimeEffects,
} from '../core/timeEffects.js';
import { COMBAT_PACE_PRESENTATION, combatPaceSourceIntensity } from './combatPacePresentation.js';
import { resolveGovernedCombatSpeed, resolvePropulsionProfile } from '../core/flight/propulsionCatalog.js';
import { WEAPONS } from '../data/weapons.js';
import { arcadeEffectsLevel } from '../data/swarmJuice.js';
import { isSwarmRuleset } from '../systems/survivalSwarm.js';
import { createCameraGate, HULL_BLOW_MIN_FRACTION, playerBlowFraction } from './shakeAdmission.js';
import {
  VL_WAKE_AT,
  VL_COLOR,
  VL_COMPOSITE,
  publishVelocityLanguage,
  resolveExceptionalSpeed,
  resolveRegionCrossfade,
  velocityBandDrive,
  velocityLanguageFlag,
} from './velocityLanguage.js';
import { resolveMasslineFeelPunch } from './masslinePresentation.js';
import { resolveVfxAccessibilityProfile } from './vfxAccessibility.js';
import { shouldRedrawAfterLatePresent } from './admissionSliceBudget.js';
import { fillSpeedLineStreak, speedLineStreakGradient } from './speedLineStrokeCache.js';
import { LINE_RATING_TIER_MAX, lineThrowTierForBody } from '../data/lineRating.js';
import {
  createBodyImpactCompressionBook,
  resolveContactSquashTier,
  resolvePlayerHeavyStrikeTier,
} from './bodyImpactCompression.js';

/**
 * Player Screen Shake slider (0–100). Absent means full shake, matching the slider's
 * displayed default. 0 is a real choice: impacts still register, the camera does not shudder.
 */
export function screenShakeScale(settings) {
  const video = settings && settings.video;
  const raw = video && video.screenShake;
  if (raw == null || raw === '') return 1;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1;
  return Math.max(0, Math.min(1, n / 100));
}

// Weapon recoil weight lookup (built once). The player's own gun firing produces zero camera
// response today — that inertness is the #1 "combat feels flat" tell. We scale the recoil kick by
// weapon size (S/M/L) and damage type (explosive/kinetic hit harder than energy/thermal), and by
// how slow the rate-of-fire is (a single railgun shot should punch more than a pulse laser tick).
// Fully data-driven: new weapons in WEAPONS[] get scaled automatically, no hardcoded IDs.
const WEAPON_BY_ID = new Map(WEAPONS.map((w) => [w.id, w]));

// Kinetic crunch maps heavy contacts onto camera FOV and trauma. Duration fields
// remain in the pure cue descriptions for existing consumers; this presentation
// owner applies neither a pose hold nor a simulation time dip.
export const CRUNCH_FRAME_S = 1 / 60;
export const CRUNCH_HOLD_MIN_S = CRUNCH_FRAME_S;
export const CRUNCH_HOLD_MAX_S = CRUNCH_FRAME_S * 2;
export const CRUNCH_MASS_REF = 24;           // torpedo L — curve ceiling
export const CRUNCH_IMPULSE_REF = 320;       // torpedo authored impulse
export const CRUNCH_REPEATER_ROF = 3.5;      // /s — at or above this, never hold
export const CRUNCH_RECOIL_FOV_MAX = 2.8;    // deg — heavy muzzle kick ceiling (below death punch)

const CRUNCH_FAMILY = new Set(['kinetic', 'explosive']);

// G18-03 — "redline": a light screen shake while the boost has been held at the governed boost
// cap. The arm time keeps the dash's own anticipation beats owning the press edge; the feed is
// a continuous trauma trickle (equilibrium ~0.5, ≈0.45 wu inside FEEL.md's 0.3–0.8 light band),
// not stacked discrete kicks. Reduced motion carries zero — the packet wants it off, not 25%.
const REDLINE_ARM_S = 1.0;
const REDLINE_TOP_FRACTION = 0.85;
const REDLINE_TRAUMA_PER_S = 1.0;

function weaponRecord(weaponId) {
  return weaponId != null ? WEAPON_BY_ID.get(weaponId) || null : null;
}

function recoilWeight(weaponId) {
  const w = weaponRecord(weaponId);
  if (!w) return 0.08;   // unknown weapon — small default kick
  let weight = 0.06;     // baseline
  if (w.size === 'M') weight = 0.10;
  if (w.size === 'L') weight = 0.14;
  if (w.damageType === 'explosive') weight *= 1.6;   // missiles/torpedoes
  if (w.damageType === 'kinetic') weight *= 1.25;    // railgun/autocannon
  if (w.damageType === 'thermal') weight *= 0.9;     // plasma
  // slow heavy hitters (low rof) punch harder per shot; fast weapons stay light to avoid nausea
  const rof = w.rof || 0;
  if (rof > 0 && rof < 1.5) weight *= 1.3;
  // Authored mass is the "kicking the universe" term: a 2 t pulse stays light, a 24 t torpedo
  // leans on the cap. Size/type still set the family; mass decides how hard that family hits.
  const mass = Number.isFinite(w.mass) ? Math.max(0, w.mass) : 0;
  weight *= 0.75 + 0.45 * Math.min(1, mass / CRUNCH_MASS_REF);
  return Math.min(0.28, weight);
}

const RECOIL_BY_WEAPON = new Map();

/**
 * Mass-scaled muzzle kick. Pure. motionReduce returns null so the fire listener can no-op
 * without touching FOV or trauma. Light repeaters stay under a degree; a torpedo shoves harder.
 */
export function resolveKineticRecoil(weaponId, context = {}) {
  if (context.motionReduce) return null;
  if (context.photoMode || photoModeFeelPresentation(context.state).silencePunch) return null;
  if (context.mode && context.mode !== 'flight') return null;
  const key = weaponId == null ? null : weaponId;
  let cached = RECOIL_BY_WEAPON.get(key);
  if (!cached) {
    const w = weaponRecord(weaponId);
    const weight = recoilWeight(weaponId);
    const mass = w && Number.isFinite(w.mass) ? Math.max(0, w.mass) : 0;
    const massU = Math.min(1, mass / CRUNCH_MASS_REF);
    const fov = Math.min(
      CRUNCH_RECOIL_FOV_MAX,
      RECOIL_FOV_MIN + (RECOIL_FOV_MAX - RECOIL_FOV_MIN) * Math.min(1, weight / 0.2) + massU * 0.85,
    );
    const trauma = weight * 0.4 * (1 + massU * 0.65);
    cached = Object.freeze({
      weaponId: key == null ? null : String(key),
      weight,
      mass,
      fov,
      trauma,
      stallsSim: false,
    });
    RECOIL_BY_WEAPON.set(key, cached);
  }
  return cached;
}

function kineticBody(weapon, payload = {}) {
  const type = (weapon && weapon.damageType) || payload.type || payload.damageType || '';
  if (!CRUNCH_FAMILY.has(type)) return null;
  const mass = weapon && Number.isFinite(weapon.mass) ? Math.max(0, weapon.mass) : 0;
  const rof = weapon && Number.isFinite(weapon.rof) ? Math.max(0, weapon.rof) : 0;
  const impulse = weapon && Number.isFinite(weapon.impulsePerHit) ? Math.max(0, weapon.impulsePerHit) : 0;
  const massU = Math.min(1, mass / CRUNCH_MASS_REF);
  const impulseU = Math.min(1, impulse / CRUNCH_IMPULSE_REF);
  const explosive = type === 'explosive' ? 1 : 0;
  const body = Math.min(1, 0.35 * massU + 0.45 * impulseU + 0.20 * explosive);
  return { type, mass, rof, impulse, massU, impulseU, explosive, body };
}

/**
 * Crunch for a combat:damage receipt. Pure: no DOM, no timeScale write, no RNG.
 * Heavy kinetic / explosive contacts return legacy duration metadata plus mass-scaled FOV/trauma.
 * Light repeaters return a rhythmic tick (hsDur = 0). motionReduce / photo / non-flight
 * / uninvolved NPC furballs return null.
 */
export function resolveKineticCrunch(payload, context = {}) {
  if (!payload) return null;
  if (context.motionReduce) return null;
  if (context.photoMode || photoModeFeelPresentation(context.state).silencePunch) return null;
  if (context.mode && context.mode !== 'flight') return null;
  const playerId = context.playerId;
  const playerInvolved = !!(
    payload.isPlayer
    || (playerId != null && (payload.targetId === playerId || payload.attackerId === playerId))
  );
  if (!playerInvolved) return null;

  const struck = !!(
    payload.armorHit || payload.hullHit || payload.shieldHit || payload.brokeShield
    || payload.shieldAbsorbed || (Number.isFinite(payload.amount) && payload.amount > 0)
  );
  if (!struck) return null;

  const weapon = weaponRecord(payload.weaponId);
  const kin = kineticBody(weapon, payload);
  if (!kin) return null;

  const heavy = kin.body >= 0.35
    || (kin.mass >= 8 && kin.impulse >= 100)
    || (kin.explosive === 1 && kin.mass >= 7);
  let hsDur = 0;
  if (heavy && !(kin.rof >= CRUNCH_REPEATER_ROF)) {
    const holdT = Math.min(1, 0.55 * kin.body + 0.45 * kin.impulseU);
    hsDur = CRUNCH_HOLD_MIN_S + (CRUNCH_HOLD_MAX_S - CRUNCH_HOLD_MIN_S) * holdT;
  }

  const fov = 0.35 + kin.body * (heavy ? 2.45 : 0.75);
  const trauma = 0.04 + kin.body * (heavy ? 0.30 : 0.07);
  let id = 'crunch.tick';
  if (heavy && kin.explosive) id = 'crunch.warhead';
  else if (heavy && (kin.impulse >= 150 || (kin.rof > 0 && kin.rof < 1.2))) id = 'crunch.rail';
  else if (heavy) id = 'crunch.slug';

  return Object.freeze({
    id,
    hsDur,
    fov,
    trauma,
    mass: kin.mass,
    body: kin.body,
    // Cue metadata never permits holding the picture against a running simulation.
    holdsPose: false,
  });
}

// OVH-06a / R10 - a hard blow to the player's own hull (>= 8 % of max hull in one hit) is the only
// damage the camera answers: a small kick toward the side the blow came from, and a red edge pulse
// on that side of the screen. Pure: the caller supplies the direction and the accessibility id.
export const EDGE_PULSE_PEAK = 0.55;
export const EDGE_PULSE_DECAY_PER_S = 3.2;
export const EDGE_STATIC_TINT = 0.28;
export const EDGE_STATIC_HOLD_S = 0.9;
export const HULL_KICK_BASE_WU = 0.6;
export const HULL_KICK_PER_FRACTION_WU = 5;
export const HULL_KICK_MAX_WU = 2.4;
export function resolveHullBlowFeel(fraction, dirX, dirZ, a11yId = 'full') {
  if (!(fraction >= HULL_BLOW_MIN_FRACTION)) return null;
  const len = Math.hypot(dirX, dirZ);
  const hasDir = Number.isFinite(len) && len > 1e-6;
  const nx = hasDir ? dirX / len : 0;
  const nz = hasDir ? dirZ / len : 0;
  const reduced = a11yId !== 'full';
  return Object.freeze({
    fraction,
    hasDir,
    nx,
    nz,
    kickWu: hasDir ? Math.min(HULL_KICK_MAX_WU, HULL_KICK_BASE_WU + HULL_KICK_PER_FRACTION_WU * fraction) : 0,
    // top-down camera, no yaw follow: world +x is screen right, world +z is screen down
    edgeX: 50 + 55 * nx,
    edgeY: 50 + 55 * nz,
    peak: reduced ? EDGE_STATIC_TINT : Math.min(0.85, EDGE_PULSE_PEAK + fraction),
    static: reduced,
  });
}

// Collision impact feel (PQ-139.00). Physics impacts and combat consequence receipts share one
// frame queue; this maps deltaV onto a monotone hitstop + FOV + trauma ramp so a scrape is a
// tick and a slam is a beat. Pure: no DOM, no state, no wall-clock, no RNG.
export const COLLISION_DELTA_V_FLOOR = 8;     // WU/s — bar B9's own floor; below this is touching
export const COLLISION_DELTA_V_REF = 150;     // WU/s — reference slam; curve reaches its ceiling here
export const HS_IMPACT_MIN = 0.016;           // s — ~one rendered frame at the deltaV floor
export const HS_IMPACT_MAX = 0.09;            // s — slam ceiling; well under HS_CAPITAL_KILL
// A heavy contact is a beat, not a camera wobble: hold the rendered frame for at most
// three frames at 60 Hz. The simulation never pauses; only the camera's presentation clock
// is frozen. Motion-reduce and photo mode already bail above.
export const HS_CAMERA_HOLD_MAX = 0.05;
const SWARM_HERO_HOLD_REARM_S = 0.8;
export const COLLISION_HITSTOP_COOLDOWN = 0.18; // s of real frame time between armed collision beats
// F9 — the rope's joke is three bodies agreeing. A player-caused release whose contact chain
// reaches a THIRD distinct body earns exactly one extra dip, long enough to see the chain land.
// It is not a resource: one beat per causal root, inside a short window; a two-body contact and
// an NPC-only chain stay silent.
export const CHAIN_BEAT_WINDOW_TICKS = 90; // sim ticks after the causal root — a throw resolves fast
export const CHAIN_BEAT_DIP_S = 0.14;      // s — the extra beat's dip
export const CHAIN_BEAT_FOV = 2.0;         // deg — modest punch so the second beat reads
// While cooling, only a MEANINGFULLY harder hit interrupts the armed beat. A bare `>` let a grind
// whose deltaV crept up frame over frame (10 -> 12 -> 15 ...) re-arm every single frame and
// machine-gun the effect; the ratio makes the escalation have to be real, not incidental.
export const COLLISION_UPGRADE_RATIO = 1.5;
const FOV_IMPACT_MAX = 3.5;                   // deg additive ceiling
const TRAUMA_IMPACT_MAX = 0.35;               // camera trauma ceiling
const COLLISION_TRAUMA_RANGE = 400;           // WU — inverse-square falloff starts past this
const IMPACT_KNOCK_DV = 40;                   // WU/s — scrape → knock
const IMPACT_SLAM_DV = 100;                   // WU/s — knock → slam

// Directed camera kick (PQ-159.00). Hitstop/FOV/trauma are scalar — they can say HOW HARD, never
// WHICH WAY. The kick is the translational half of the same collision beat: the whole frame slides
// a few world units along the direction the hull was knocked, then eases back through the same
// rate-limited cooldown. Magnitude is keyed to EXCHANGED MOMENTUM (dp / exchangedMomentum,
// mass·wu/s), never to damage — the packet's law is that a kick is bought with physics, not with
// hit points. Piecewise-linear between rows; below the first row the contact is a touch, not a
// kick, and the last row is the ceiling (dp 8000 is also the trauma cap reference in camera.js).
export const IMPACT_KICK_MOMENTUM_FLOOR = 160; // mass·wu/s — deltaV 8 on a mass-20 hull, the scrape floor
export const IMPACT_KICK_TABLE = Object.freeze([
  Object.freeze({ momentum: 160,  kickWu: 0.30 }),
  Object.freeze({ momentum: 800,  kickWu: 0.90 }),
  Object.freeze({ momentum: 2000, kickWu: 1.80 }),
  Object.freeze({ momentum: 4000, kickWu: 2.60 }),
  Object.freeze({ momentum: 8000, kickWu: 3.20 }),
]);

/** Peak kick displacement (world units) for a contact that exchanged `momentum`. Pure, monotone. */
export function impactKickFromMomentum(momentum) {
  const dp = Number.isFinite(momentum) ? Math.max(0, momentum) : 0;
  const rows = IMPACT_KICK_TABLE;
  if (dp < IMPACT_KICK_MOMENTUM_FLOOR) return 0;
  const last = rows[rows.length - 1];
  if (dp >= last.momentum) return last.kickWu;
  for (let i = 0; i < rows.length - 1; i++) {
    const lo = rows[i];
    const hi = rows[i + 1];
    if (dp <= hi.momentum) {
      const t = (dp - lo.momentum) / (hi.momentum - lo.momentum);
      return lo.kickWu + (hi.kickWu - lo.kickWu) * t;
    }
  }
  return last.kickWu;
}

// --- Player-caused weapon impact: the directed half of a heavy shot ------------------------------
// A collision kick is bought with exchanged momentum; a weapon hit is bought with the shot's
// authored impulse. The same bounded table decides HOW HARD, so a light repeater is silent and a
// spinal lance shoves the frame a little; the receipt's approach vector decides WHICH WAY the
// target was knocked, and the frame slides that way. This is the player's own shot landing —
// never trauma/burn, never an FOV punch, and the hold is the shared presentation-only contact
// ceiling (the simulation clock is never touched). motionReduce and photo mode silence it at the
// resolver, exactly like every other feel channel.
export const WEAPON_KICK_WU_MAX = 1.8;   // world units — below every collision slam row
export const WEAPON_KICK_ID = 'weapon.impactKick';

function weaponImpulsePerHit(weapon) {
  if (!weapon) return 0;
  if (Number.isFinite(weapon.impulsePerHit)) return Math.max(0, weapon.impulsePerHit);
  const base = weapon.baseId ? WEAPON_BY_ID.get(weapon.baseId) : null;
  return base && Number.isFinite(base.impulsePerHit) ? Math.max(0, base.impulsePerHit) : 0;
}

function weaponReferenceDamage(weapon) {
  if (!weapon) return 0;
  if (Number.isFinite(weapon.dmg) && weapon.dmg > 0) return weapon.dmg;
  const base = weapon.baseId ? WEAPON_BY_ID.get(weapon.baseId) : null;
  return base && Number.isFinite(base.dmg) && base.dmg > 0 ? base.dmg : 0;
}

/**
 * Pure directional kick for a heavy weapon hit the player CAUSED. `out` is a retained caller
 * record so the live listener allocates nothing. Returns null for light shots (below the
 * momentum floor), for hits the player took rather than dealt, and under every vestibular gate.
 */
export function resolveWeaponImpactKick(payload, context = {}, out = null) {
  if (!payload) return null;
  if (context.motionReduce) return null;
  if (context.photoMode || photoModeFeelPresentation(context.state).silencePunch) return null;
  if (context.mode && context.mode !== 'flight') return null;
  const playerId = context.playerId;
  if (playerId == null) return null;
  // Only the player's own shot answers here. Getting hit is the shield/armor/hull feel ladder.
  if (payload.attackerId !== playerId) return null;
  if (payload.targetId === playerId || payload.isPlayer) return null;
  const struck = payload.armorHit || payload.hullHit || payload.shieldHit || payload.brokeShield
    || (Number.isFinite(payload.amount) && payload.amount > 0);
  if (!struck) return null;

  const weaponId = payload.weaponId
    || (payload.origin && (payload.origin.weaponId || payload.origin.id))
    || null;
  const weapon = weaponRecord(weaponId);
  const impulse = weaponImpulsePerHit(weapon);  if (!(impulse > 0)) return null;
  const refDamage = weaponReferenceDamage(weapon);
  const amount = Number.isFinite(payload.amount) ? Math.max(0, payload.amount)
    : Number.isFinite(payload.applied) ? Math.max(0, payload.applied) : 0;
  // Delivered fraction of the authored shot: a torpedo's splash is not the direct hit.
  const delivered = refDamage > 0 ? Math.min(1.25, Math.max(0.25, amount / refDamage)) : 1;
  const momentum = impulse * delivered;
  const shieldOnly = payload.shieldHit && !payload.armorHit && !payload.hullHit;
  const kickWu = Math.min(
    WEAPON_KICK_WU_MAX,
    impactKickFromMomentum(momentum) * (shieldOnly ? 0.85 : 1),
  );
  if (!(kickWu > 0)) return null;

  // Direction the target was knocked: the shot's own travel, then the attacker→target line,
  // then the surface normal (a shot travels INTO the surface). No direction, no kick.
  let dirX = 0;
  let dirZ = 0;
  const approach = payload.approach;
  if (approach && Number.isFinite(approach.x) && Number.isFinite(approach.z)) {
    dirX = approach.x;
    dirZ = approach.z;
  }
  if (dirX === 0 && dirZ === 0 && context.state && context.state.entities
    && typeof context.state.entities.get === 'function') {
    const attacker = context.state.entities.get(payload.attackerId);
    const target = context.state.entities.get(payload.targetId);
    if (attacker && attacker.pos && target && target.pos) {
      dirX = target.pos.x - attacker.pos.x;
      dirZ = target.pos.z - attacker.pos.z;
    }
  }
  if (dirX === 0 && dirZ === 0 && payload.normal
    && Number.isFinite(payload.normal.x) && Number.isFinite(payload.normal.z)) {
    dirX = -payload.normal.x;
    dirZ = -payload.normal.z;
  }
  const len = Math.hypot(dirX, dirZ);
  if (!(len > 1e-6)) return null;
  dirX /= len;
  dirZ /= len;

  // The shared contact ceiling, scaled by the kick's own weight: 1–2 frames, never a pose hold.
  const holdS = CRUNCH_HOLD_MIN_S
    + (CRUNCH_HOLD_MAX_S - CRUNCH_HOLD_MIN_S) * Math.min(1, kickWu / WEAPON_KICK_WU_MAX);

  const result = out || {};
  result.id = WEAPON_KICK_ID;
  result.weaponId = weaponId == null ? null : String(weaponId);
  result.kickWu = kickWu;
  result.dirX = dirX;
  result.dirZ = dirZ;
  result.holdS = holdS;
  result.momentum = momentum;
  result.shieldOnly = !!shieldOnly;
  result.holdsPose = false;
  result.stallsSim = false;
  if (out) return result;
  return Object.freeze(result);
}

// Optional caller-owned output lets the event bridge reuse its pending record.
/** Photo mode is a still: no punch, vignette, or speed-line overlay on the store shot. */
export function photoModeFeelPresentation(state) {
  const active = !!(state && state.render && state.render.photoMode && state.render.photoMode.active);
  return {
    active,
    silencePunch: active,
    hideVignette: active,
    hideSpeedLines: active,
  };
}

export function resolveCollisionFeel(impact, context = {}, out = null) {
  if (!impact) return null;
  if (context.motionReduce) return null;
  if (context.photoMode || photoModeFeelPresentation(context.state).silencePunch) return null;
  if (context.mode !== 'flight') return null;
  if (context.playerContact === true) return null;
  // C2: the curve reads the pre-solve closing speed (context.feelDeltaV) when the receipt carries
  // it — the solver's per-tick clamp must not flatten a 400 WU/s ram into a 40 WU/s nudge.
  const deltaV = Number.isFinite(context.feelDeltaV) && context.feelDeltaV > 0
    ? context.feelDeltaV
    : context.deltaV;
  if (!Number.isFinite(deltaV) || deltaV < COLLISION_DELTA_V_FLOOR) return null;

  // Normalise against the reference slam. sqrt so a scrape is a tick and a slam is a beat.
  const u = Math.min(1, Math.max(0, deltaV / COLLISION_DELTA_V_REF));
  const t = Math.sqrt(u);

  const hsDur = Math.min(
    HS_IMPACT_MAX,
    Math.max(HS_IMPACT_MIN, HS_IMPACT_MIN + (HS_IMPACT_MAX - HS_IMPACT_MIN) * t),
  );
  const fov = Math.min(FOV_IMPACT_MAX, FOV_IMPACT_MAX * t);
  const dist = Number.isFinite(context.playerDistance) ? Math.max(0, context.playerDistance) : 0;
  const d2 = dist * dist;
  const range2 = COLLISION_TRAUMA_RANGE * COLLISION_TRAUMA_RANGE;
  const falloff = d2 <= range2 ? 1 : range2 / d2;
  const trauma = Math.min(TRAUMA_IMPACT_MAX, TRAUMA_IMPACT_MAX * t * falloff);

  // Directed kick (PQ-159.00): magnitude from the exchanged-momentum table, attenuated by the same
  // inverse-square distance falloff as trauma so a distant NPC bump does not shove the player's
  // frame. Direction is caller-resolved (context.kickDirX/Z — the way the knocked hull went); a
  // missing or degenerate direction yields magnitude-only fields with a zero unit vector, and the
  // camera declines a directionless kick.
  // Row 545: the directed kick answers only T4+ (hulk-class) contact — the heavier of the two
  // bodies must be a whole dead hull or bigger. Callers that cannot name a tier keep the
  // momentum table's old answer.
  const kickTier = Number.isFinite(context.kickTier) ? context.kickTier : LINE_RATING_TIER_MAX;
  const kickWu = kickTier >= 4 ? impactKickFromMomentum(context.momentum) * falloff : 0;
  let kickX = 0;
  let kickZ = 0;
  const kdx = Number.isFinite(context.kickDirX) ? context.kickDirX : 0;
  const kdz = Number.isFinite(context.kickDirZ) ? context.kickDirZ : 0;
  const kLen = Math.hypot(kdx, kdz);
  if (kickWu > 0 && kLen > 1e-6) {
    kickX = kdx / kLen;
    kickZ = kdz / kLen;
  }

  let id = 'impact.slam';
  if (deltaV < IMPACT_KNOCK_DV) id = 'impact.scrape';
  else if (deltaV < IMPACT_SLAM_DV) id = 'impact.knock';

  // The slam's weight comes from the camera kick and trauma below. It
  // never holds poses against a running sim (that snap read as the ship losing its place).
  if (!out) return Object.freeze({ id, deltaV, hsDur, fov, trauma, kickWu, kickX, kickZ });
  out.id = id;
  out.deltaV = deltaV;
  out.hsDur = hsDur;
  out.fov = fov;
  out.trauma = trauma;
  out.kickWu = kickWu;
  out.kickX = kickX;
  out.kickZ = kickZ;
  return out;
}

// Contact-rate scratches: resolveCollisionFeel only reads its inputs and traumaFromContact
// returns a scalar, so the literal temporaries below never escape — reusing them removes
// three allocations per emitted contact.
const _traumaImpactScratch = { dp: 0 };
const _traumaCtxScratch = {
  mode: 'flight',
  deltaV: 0,
  feelDeltaV: 0,
  momentum: 0,
  playerDistance: 0,
  motionReduce: false,
  photoMode: false,
  playerContact: false,
  state: null,
};
const _traumaOutScratch = {};

/** One trauma number for a contact. Physics, the camera helper, and the flash all call this. */
export function traumaFromContact(dp, context = {}) {
  const momentum = Number.isFinite(dp) ? Math.max(0, dp) : 0;
  const pre = Number.isFinite(context.feelDeltaV)
    ? context.feelDeltaV
    : context.preSolveClosingSpeed;
  const playerDeltaV = Number.isFinite(context.playerDeltaV) ? Math.max(0, context.playerDeltaV) : 0;
  const deltaV = Number.isFinite(pre) && pre > 0
    ? pre
    : Number.isFinite(context.deltaV) && context.deltaV > 0
      ? context.deltaV
      : playerDeltaV > 0
        ? playerDeltaV
        : momentum / 20;
  _traumaImpactScratch.dp = momentum;
  const ctx = _traumaCtxScratch;
  ctx.mode = context.mode || 'flight';
  ctx.deltaV = deltaV;
  ctx.feelDeltaV = Number.isFinite(pre) && pre > 0 ? pre : deltaV;
  ctx.momentum = momentum;
  ctx.playerDistance = Number.isFinite(context.playerDistance) ? context.playerDistance : 0;
  ctx.motionReduce = context.motionReduce === true;
  ctx.photoMode = context.photoMode === true;
  ctx.playerContact = context.playerContact === true;
  ctx.state = context.state;
  const feel = resolveCollisionFeel(_traumaImpactScratch, ctx, _traumaOutScratch);
  return feel && Number.isFinite(feel.trauma) ? feel.trauma : 0;
}

/**
 * FB-084 — the victim's acoustic mass for the weight-keyed kill beat, read off the dying entity
 * the same way the physics solver and the collision-cue ladder read it: the entity's authored
 * mass first, then its physics body, then the combat data record, then the kill receipt. An
 * unknown mass falls back to the collision law's ACOUSTIC_MASS_UNKNOWN, which the camera's tier
 * table maps to the conservative medium beat (the old unconditional kiss), never to silence.
 */
// A Bruiser (~170 t) is a heavy; a Wasp (~16 t) is not.
const THROW_KILL_HEAVY_MASS = 120;
function victimAcousticMass(receipt, state) {
  const entity = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(receipt.id)
    : null;
  const candidates = [
    entity && entity.mass,
    entity && entity.physicsBody && entity.physicsBody.mass,
    entity && entity.data && entity.data.mass,
    receipt && receipt.mass,
  ];
  for (let i = 0; i < candidates.length; i++) {
    const m = candidates[i];
    if (Number.isFinite(m) && m > 0) return m;
  }
  return 0;
}

// World-event kill feedback is only meaningful inside the local action envelope. A remote NPC
// kill must not perturb the player's camera, while a nearby off-player kill still gets its light
// punch so the surrounding fight has a readable consequence.
const KILL_CAMERA_RELEVANCE_WU = 700;

function killCameraIsMeaningfullyNearby(state, position) {
  if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.z)) return false;
  const entities = state && state.entities;
  const playerId = state && state.playerId;
  const player = playerId != null && entities && typeof entities.get === 'function'
    ? entities.get(playerId)
    : null;
  const playerPos = player && player.pos;
  if (!playerPos || !Number.isFinite(playerPos.x) || !Number.isFinite(playerPos.z)) return false;
  const dx = playerPos.x - position.x;
  const dz = playerPos.z - position.z;
  return dx * dx + dz * dz <= KILL_CAMERA_RELEVANCE_WU * KILL_CAMERA_RELEVANCE_WU;
}

const STYLE_ID = 'sf-feel-style';

// Cue durations sequence camera accents only. Automatic presentation cues
// never request simulation time.
const HS_HEAVY = 0.055;       // s — camera beat duration for a heavy hit (big damage)
const HS_SHIELD_BREAK = 0.04; // s — shield-break camera beat (spec2/02 §3)
const HS_ARMOR_HIT = 0.0;     // s — armor hits do NOT freeze (spec2/02 §3)
const HS_HULL_HIT = 0.0;      // s — hull hits do NOT freeze (spec2/02 §3)
const HS_KILL = 0.06;         // s — small-kill camera beat (spec2/02 §3)
const HS_CAPITAL_KILL = 0.80; // s — capital-kill camera window (≤ 800 ms, spec2/02 §3)
const HS_DEATH = 0.90;        // s — camera beat duration for the player dying
export const DEATH_BELL_FRAME_HOLD_S = 0.25;
// Rated-moment feel (PQ-146.03 + PQ-159.02). A `moment:holyShit` bus event is the moment
// detector's output (bulletTime rates `stunt:trickDetected`). This owner applies
// a camera accent and stinger; gameplay owns any separate deliberate time effect.
export const BEAT_SEED = 15902;
export const BEAT_DIP_MS = 150;
export const BEAT_DIP_S = BEAT_DIP_MS / 1000;
export const BEAT_HOLD_S = BEAT_DIP_S;
export const BEAT_STINGER = 'moment.stinger';
export const BEAT_TIME_SOURCE = 'feel:hit-stop';
export const BEAT_SCALE = 0.12;
export const MOMENT_DETECTOR_EVENT = 'moment:holyShit';
const MOMENT_FEEL_HS = BEAT_DIP_S; // 150 ms beat (was a 60 ms kiss)
const MOMENT_FOV_BASE = 2.5;      // deg — FOV punch base for a threshold moment
const MOMENT_FOV_PER_SCORE = 0.15;// deg per rated score point above threshold
const MOMENT_FOV_MAX = 6.0;       // deg — moment FOV ceiling (below the 7° death punch)
const MOMENT_TRAUMA = 0.25;       // camera trauma kick on a rated moment

export function isMomentDetectorEvent(eventName) {
  return String(eventName || '') === MOMENT_DETECTOR_EVENT;
}

/** Pure: the 150 ms beat fires only on the moment detector. Collisions and unrated tricks return null. */
export function resolveMomentBeat(eventName, payload = {}, context = {}) {
  if (!isMomentDetectorEvent(eventName)) return null;
  if (context.motionReduce) return null;
  if (context.mode && context.mode !== 'flight') return null;
  const score = Number.isFinite(Number(payload && payload.score)) ? Number(payload.score) : 0;
  const fov = Math.min(MOMENT_FOV_MAX, MOMENT_FOV_BASE + Math.max(0, score) * MOMENT_FOV_PER_SCORE);
  return Object.freeze({
    dipMs: payload.presentationOwner==='stuntGrammar'?0:BEAT_DIP_MS,
    dipS: payload.presentationOwner==='stuntGrammar'?0:BEAT_DIP_S,
    holdS: BEAT_HOLD_S,
    scale: BEAT_SCALE,
    stinger: payload.presentationOwner==='stuntGrammar'?null:BEAT_STINGER,
    source: BEAT_TIME_SOURCE,
    fov,
    trauma: MOMENT_TRAUMA,
    death: false,
  });
}

export function applyMomentBeat(host, beat) {
  if (!host || !beat) return false;
  const ctrl = host.state && host.state.render && host.state.render.cameraCtrl;
  if (ctrl && typeof ctrl.hold === 'function') ctrl.hold(beat.holdS, 'moment');
  const bus = host.bus;
  if (bus && typeof bus.emit === 'function' && beat.stinger) {
    bus.emit('audio:cue', { id: beat.stinger, importance: 0.9 });
  }
  return true;
}
const FOV_PUNCH_HEAVY = 2.2;   // deg additive on heavy hit
const FOV_PUNCH_KILL  = 4.0;   // deg additive on kill
const FOV_PUNCH_DEATH = 7.0;   // deg additive on player death
const FOV_DECAY = 6.5;         // exponential decay rate (higher = snappier return)
// U13 (WF-15 dense-scene legibility): the punch ENVELOPE still steps to full amplitude so combat
// energy is unchanged, but the applied camera FOV rises at a bounded rate so dense recoil+hit
// stacking cannot thrash the projection matrix at 100+ deg/s. Decay only runs once the applied
// FOV has caught the envelope peak — spectacle lands in full; only the discontinuous jump is gone.
export const FOV_PUNCH_RISE_RATE = 28; // deg/s — full 2.2° heavy punch peaks in ~80 ms
export const FOV_PUNCH_CAP = FOV_PUNCH_DEATH + 1;
// Weapon-recoil fov kick (per player shot). Smaller than a heavy-hit punch since it fires often; a
// quick 0.5-1.5° kick that decays fast reads as "kickback" without going seasick on auto fire.
const RECOIL_FOV_MAX = 1.5;    // deg additive per shot (scaled down by recoilWeight)
const RECOIL_FOV_MIN = 0.4;    // floor so even the lightest weapon nudges the fov a touch

const VIG_HEAVY = 0.18;   // peak vignette opacity for a heavy hit on the player
const VIG_DEATH = 0.55;   // peak vignette opacity for player death
const VIG_DECAY = 4.0;    // vignette fade rate

// a11y-hit-vignette — the damage vignette is a full-screen red edge wash. Authored, it snaps to
// its peak on every hit on the player and fades at VIG_DECAY, so sustained enemy fire re-fires it
// at the hit cadence: a red full-screen flicker at 3-8 Hz. It ignored "Reduce flashing" entirely,
// and "Reduce motion" deleted it outright (the early return that drops the FOV punch dropped the
// wash with it), although the wash is light, not motion. One profile per axis, the same
// vfxAccessibility profile every flash sprite already obeys ("stretch, never silence"):
//   full            — authored, byte-for-byte: instant peak, fast fade.
//   reduced-motion  — the wash stays (it is not vestibular), lower and held a little longer,
//                     the FB-077 1.8x hold grammar.
//   reduced-flash   — no snap and no re-strobe: the tint SWELLS to a lower peak, HOLDS while hits
//                     keep landing, then releases slowly, so a burst of fire reads as one steady
//                     red edge instead of a flicker. A light hit still reads (the legibility floor).
// The flash axis is the stricter read for light, so reduced motion + reduced flash takes it.
export const VIG_REDUCED_PEAK_FLOOR = 0.05;    // a stretched wash never fades below legibility
export const VIG_FLASH_RISE_PER_S = 0.6;       // opacity/s: ~90 ms to a heavy-hit peak, no snap
export const VIG_FLASH_HOLD_S = 0.6;           // held at peak after the latest hit lands
export const VIG_FLASH_DECAY = 1.2;            // slow release (~0.8 s time constant)
export const VIG_MOTION_HOLD_S = 0.16;         // the house reduced-motion flash floor (vfxAccessibility)
export const VIG_MOTION_DECAY = VIG_DECAY / 1.8;

const VFX_REDUCED_MOTION = resolveVfxAccessibilityProfile({ video: { motionReduce: true } });
const VFX_REDUCED_FLASH = resolveVfxAccessibilityProfile({ accessibility: { flashReduce: true } });
const VIGNETTE_FULL = Object.freeze({
  id: 'full', peakScale: 1, peakFloor: 0, riseRate: Infinity, holdS: 0, decayRate: VIG_DECAY,
});
const VIGNETTE_REDUCED_MOTION = Object.freeze({
  id: 'reduced-motion', peakScale: VFX_REDUCED_MOTION.flashOpacityScale, peakFloor: VIG_REDUCED_PEAK_FLOOR,
  riseRate: Infinity, holdS: VIG_MOTION_HOLD_S, decayRate: VIG_MOTION_DECAY,
});
const VIGNETTE_REDUCED_FLASH = Object.freeze({
  id: 'reduced-flash', peakScale: VFX_REDUCED_FLASH.flashOpacityScale, peakFloor: VIG_REDUCED_PEAK_FLOOR,
  riseRate: VIG_FLASH_RISE_PER_S, holdS: VIG_FLASH_HOLD_S, decayRate: VIG_FLASH_DECAY,
});
const VIGNETTE_REDUCED_BOTH = Object.freeze({ ...VIGNETTE_REDUCED_FLASH, id: 'reduced-motion-and-flash' });

/**
 * The damage-vignette profile for the player's settings. Shared immutable records keyed off the
 * same vfxAccessibility resolution the flash sprites use, so the wash and the sprites agree on
 * which axis is active; the amplitude scale is that profile's own flash opacity scale.
 */
export function resolveDamageVignetteProfile(settings) {
  const vfx = resolveVfxAccessibilityProfile(settings);
  let profile = VIGNETTE_FULL;
  if (vfx.id === 'reduced-motion') profile = VIGNETTE_REDUCED_MOTION;
  else if (vfx.id === 'reduced-flash') profile = VIGNETTE_REDUCED_FLASH;
  else if (vfx.id === 'reduced-motion-and-flash') profile = VIGNETTE_REDUCED_BOTH;
  return profile;
}

/** Profile-scaled peak for an authored vignette peak: softened, never below the floor, never above authored. */
export function damageVignettePeak(authoredPeak, profile = VIGNETTE_FULL) {
  const peak = Number.isFinite(authoredPeak) ? Math.max(0, authoredPeak) : 0;
  if (!(peak > 0)) return 0;
  const p = profile || VIGNETTE_FULL;
  return Math.max(peak * p.peakScale, Math.min(peak, p.peakFloor));
}

/**
 * One vignette frame, pure and allocation-free. `v` = { level, target, hold } is written in place:
 * the level rises toward a pending target at the profile's rise rate (instant when Infinity), the
 * hold counts down once the level has arrived, then the level decays exponentially. With the full
 * profile (no target, no hold) this is exactly the authored `vig += -vig * VIG_DECAY * dt`.
 */
export function stepDamageVignette(v, profile, dt) {
  const p = profile || VIGNETTE_FULL;
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  let level = Number.isFinite(v.level) ? Math.max(0, v.level) : 0;
  let target = Number.isFinite(v.target) ? Math.max(0, v.target) : 0;
  let hold = Number.isFinite(v.hold) ? Math.max(0, v.hold) : 0;
  if (target > level) {
    level = p.riseRate === Infinity ? target : Math.min(target, level + p.riseRate * step);
    if (level >= target) target = 0;
  } else {
    target = 0;
    if (hold > 0) hold = Math.max(0, hold - step);
    else level += -level * p.decayRate * step;
  }
  if (level < 0.001 && !(target > 0)) { level = 0; hold = 0; }
  v.level = level;
  v.target = target;
  v.hold = hold;
  return v;
}

// Speed-line ceilings. The streak drive is `intensity`, documented as 0..1 but historically never
// clamped: it is derived from speed/maxSpeed, and long-distance travel and cruise push that ratio
// far past 1 (ratio 10 produced intensity 15.5). Every downstream term scaled with it, and since
// the streaks composite with 'lighter', per-streak alpha above 1 saturated to fully opaque white —
// the screen washed out at high speed. These are hard ceilings, not taste: each is set at or above
// the value legitimate flight already reaches, so ordinary and boosting gameplay is untouched and
// only the runaway case is bounded.
// The ceilings are exported so the probe asserts against these names rather than its own copies of
// the numbers — a loosened ceiling here cannot pass by silently agreeing with a stale literal.
export const SL_STREAK_MAX = 46;      // count — live streak ceiling (= the boost-tier count at intensity 1)
export const SL_OPACITY_MAX = 0.55;   // 0..1 — overlay opacity ceiling (= the boost target the code aims at)
export const SL_ALPHA_MAX = 0.55;     // 0..1 — per-streak composed alpha ceiling; no streak may reach opaque
export const SL_LEN_SCALE_MAX = 1.96; // × — tail-length ceiling (0.55h clamp ÷ 0.28 max streak len: the
                                      //     point where the longest streak already saturates that clamp)
export const SL_FLOW_MAX = 2600;      // screen-px/s — streak flow ceiling; above this every streak
                                      //     recycles every frame and the field degenerates to a strobe
const SL_CLEAR_R = 0.075;      // × min(w,h) — radius around screen centre kept completely streak-free
const SL_CLEAR_FADE = 0.085;   // × min(w,h) — fade band outside that radius, so the hole reads as the
                               //     streaks parting around the ship rather than a stamped-out circle
const SL_BRIGHT_MAX = 0.95;    // × — the largest per-streak brightness `b` _newStreak can roll (0.40+0.55)

// Extreme-speed grain field. A small repeating tile is orders of magnitude cheaper than per-pixel
// noise and, being baked once from a fixed hash, is byte-identical on every boot.
const SL_NO_STREAKS = Object.freeze([]);   // iterated when the streak pass is skipped entirely
// Unit-space streak gradient stops: [offset, r, g, b, alphaMul]. Painted under a per-streak
// rotate+uniform-scale that maps (0,0)->tail, (1,0)->lead, so the whole field shares a handful
// of cached CanvasGradient objects instead of allocating one per streak per frame.
const SL_STREAK_STOPS_PLAIN = Object.freeze([
  Object.freeze([0,    160, 205, 255, 0]),
  Object.freeze([0.55, 195, 230, 255, 0.45]),
  Object.freeze([1,    232, 248, 255, 1]),
]);
const SL_STREAK_STOPS_BANDED = Object.freeze([
  Object.freeze([0,    VL_COLOR.body.r, VL_COLOR.body.g, VL_COLOR.body.b, 0]),
  Object.freeze([0.42, VL_COLOR.body.r, VL_COLOR.body.g, VL_COLOR.body.b, 0.42]),
  Object.freeze([0.78, VL_COLOR.body.r, VL_COLOR.body.g, VL_COLOR.body.b, 0.82]),
  Object.freeze([1,    VL_COLOR.head.r, VL_COLOR.head.g, VL_COLOR.head.b, 1]),
]);
const GRAIN_TILE = 96;             // px — tile edge; also the modulo that bounds the scroll offset
const GRAIN_SCROLL_PX_S = 340;     // px/s — the field shears past at a fixed rate; only its OPACITY
                                   //     tracks speed, because a field that also accelerates reads
                                   //     as a strobe, which is the loud tell the redesign removes

// Math.min/Math.max PROPAGATE NaN — `Math.min(1, Math.max(0, NaN))` is NaN, not 0. A non-finite
// velocity (a physics hiccup, a zero-mass divide) would therefore sail straight through a naive
// clamp and reach the canvas as an Infinity line width or a NaN gradient stop. Non-finite collapses
// to the floor instead: the overlay fails dark, which is the correct direction for a whiteout bug.
const clamp01 = (x) => (Number.isFinite(x) ? (x < 0 ? 0 : x > 1 ? 1 : x) : 0);
const clampTo = (x, max) => (Number.isFinite(x) ? (x < 0 ? 0 : x > max ? max : x) : 0);

/**
 * Peak-preserving FOV punch integrator (U13 / WF-15).
 *
 * `envelope` is the authored impulse amplitude (may stack). `applied` is what the PerspectiveCamera
 * actually carries. Envelope decay waits until applied has caught the peak (so a 2.2° heavy punch
 * still lands at 2.2°), and applied always rate-limits toward the envelope in BOTH directions so
 * dense recoil+hit stacking cannot thrash the projection matrix on the way up or down. Negative
 * envelopes (warp-arrival dip) mirror the same contract.
 *
 * Pure and allocation-free so the dense-scene probe and feel.frame share one implementation.
 */
export function stepFovPunch(envelope, applied, dt, riseRate = FOV_PUNCH_RISE_RATE) {
  let env = Number.isFinite(envelope) ? envelope : 0;
  let app = Number.isFinite(applied) ? applied : 0;
  const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
  const rate = Number.isFinite(riseRate) && riseRate > 0 ? riseRate : FOV_PUNCH_RISE_RATE;
  const maxStep = rate * step;

  // Decay only after the camera has reached the authored peak. Until then the envelope holds so the
  // applied FOV can still climb all the way to the impulse the designer fired.
  const caught = Math.abs(app - env) <= Math.max(1e-4, maxStep * 0.5);
  if (caught || Math.abs(app) >= Math.abs(env) - 1e-4) {
    env = damp(env, 0, FOV_DECAY, step);
    if (Math.abs(env) < 0.001) env = 0;
  }

  // Applied FOV is always rate-limited toward the envelope (rise and return). This caps projection
  // thrash under dense fire without reducing peak amplitude.
  if (env > app) app = Math.min(env, app + maxStep);
  else if (env < app) app = Math.max(env, app - maxStep);
  else app = env;
  if (Math.abs(app) < 0.001) app = 0;

  return { envelope: env, applied: app };
}

/** Clamp an impulse onto the shared punch envelope (stacking energy, hard cap). */
export function addFovPunch(envelope, add, cap = FOV_PUNCH_CAP) {
  const cur = Number.isFinite(envelope) ? envelope : 0;
  const delta = Number.isFinite(add) ? add : 0;
  const limit = Number.isFinite(cap) ? cap : FOV_PUNCH_CAP;
  // Negative adds (warp dip) floor at -3 to match the prior hard clamp.
  if (delta < 0) return Math.max(-3.0, cur + delta);
  return Math.min(cur + delta, limit);
}

// The scalar drive behind the speed-line overlay, extracted so it can be probed headlessly
// (scripts/check-speed-lines.mjs) — the canvas loop below is the only caller, so the probe tests
// the shipped math rather than a copy that can drift. Geometry and the centre guard stay in the
// loop; this owns only the numbers that used to run away.
//
// ONE SEAM, TWO VOCABULARIES. The owner-directed luminous wake replaces ADR D7's restraint policy
// (see ./velocityLanguage.js), but remains flag-switched rather than pasted over the legacy
// body, for two reasons that are not ceremony:
//
//   1. The legacy branch stays REACHABLE AND PINNED. `scripts/check-speed-lines.mjs` asserts exact
//      literals for cruise/boost against the pre-Slice-0 formulas, and those assertions exist to
//      prove the BOUNDING work never restyled ordinary flight. Deleting the branch would delete the
//      proof along with it; rewriting the literals to match the new language would be weakening the
//      assertion to fit the change, which is the one thing a regression check must never allow.
//   2. It is a kill switch. If the new vocabulary reads wrong in play, one boolean restores a known,
//      bounded, shipped look without a revert.
//
// The flag defaults ON in the browser, so the four-band language is what actually runs in the game;
// the legacy branch is what runs under node, which is why the existing pins still describe it.
// Read at CALL TIME — a cached flag cannot be opted into by a headless test.
export function speedLineDrive(
  speed,
  maxSpeed,
  boosting,
  motionReduce,
  physicsEarned = false,
  out = null,
) {
  if (velocityLanguageFlag('bands')) {
    return velocityBandDrive(speed, maxSpeed, boosting, motionReduce, physicsEarned, out);
  }
  const drive = speedLineDriveLegacy(speed, maxSpeed, boosting, motionReduce, out);
  drive.exceptionalSpeed = motionReduce
    ? 0
    : resolveExceptionalSpeed(speed, maxSpeed, physicsEarned);
  return drive;
}

// The Slice 0 bounded drive, verbatim. Exported so the probe can assert the legacy branch directly
// without having to toggle a global, and so this file states plainly which numbers are historical.
export function speedLineDriveLegacy(speed, maxSpeed, boosting, motionReduce, out = null) {
  const maxSpd = Math.max(1, Number.isFinite(maxSpeed) ? maxSpeed : 1);
  const speedRatio = Number.isFinite(speed) ? Math.max(0, speed) / maxSpd : 0;

  let intensity = 0;
  let targetOpacity = 0;
  if (boosting) {
    targetOpacity = 0.55;
    intensity = 1;
  } else if (speedRatio > 0.38) {
    // Ramp in over the top 62% of the speed range, then hold — past maxSpeed the effect is already
    // at full strength and has nothing left to say.
    intensity = clamp01((speedRatio - 0.38) / 0.62);
    targetOpacity = intensity * 0.30;
  }

  // Motion-reduce: keep the information but halve the intensity/density. These stay two separate
  // factors applied after the fact (not one folded scale) so reduced motion lands on exactly the
  // 0.45/0.55 split it has always used.
  if (motionReduce) {
    targetOpacity *= 0.45;
    intensity *= 0.55;
  }
  intensity = clamp01(intensity);
  targetOpacity = clampTo(targetOpacity, SL_OPACITY_MAX);

  // Speed scales with how fast the world is moving past the ship. We express it in screen-pixels/s
  // so the overlay looks consistent regardless of camera zoom. Base speed is a moderate drift;
  // boost pushes it toward "fast fly-by". Capped: raw `speed` is unbounded, so this term ran away
  // even once intensity was bounded.
  const baseFlow = 220 + (Number.isFinite(speed) ? Math.max(0, speed) : 0) * 1.2;
  const flowSpeed = clampTo(baseFlow * (0.55 + 0.75 * intensity) * (boosting ? 1.55 : 1.0), SL_FLOW_MAX);

  // FR-3: streak LENGTH tracks raw speed continuously so throttle is readable — decoupled from the
  // opacity gate, and deliberately not routed through the motion-reduce scale. Length is geometry
  // (contrast/parallax), not luminance, so nothing brightens. The tailLen min() below already
  // clamps the drawn result; this bounds the underlying value so it cannot grow without limit.
  const lenScale = clampTo((0.18 + 1.1 * speedRatio) * (boosting ? 1.15 : 1.0), SL_LEN_SCALE_MAX);

  const count = Math.min(SL_STREAK_MAX, Math.round((boosting ? 46 : 28) * (0.50 + 0.50 * intensity)));

  // Closed-form envelope of the per-streak alpha composed in the draw loop: opacity × the brightest
  // roll, with every other factor (edge fade, centre bias, centre gate) bounded by 1.
  const maxAlpha = clampTo(targetOpacity * SL_BRIGHT_MAX, SL_ALPHA_MAX);

  const drive = out || {};
  drive.speedRatio = speedRatio;
  drive.intensity = intensity;
  drive.targetOpacity = targetOpacity;
  drive.count = count;
  drive.lenScale = lenScale;
  drive.flowSpeed = flowSpeed;
  drive.maxAlpha = maxAlpha;
  return drive;
}

// How much a streak segment is allowed to draw, given its closest approach to screen centre.
// Returns 0 inside the clear radius and eases to 1 across the fade band. We measure the whole
// SEGMENT, not just its lead point: a streak whose head has just cleared the disc still has its
// tail lying across the ship, which is exactly the case that made the reticle unreadable.
export function speedLineCenterGate(uvLead, tailLen, p, clearR, fadeW) {
  const uLo = uvLead - tailLen;                                   // tail sits at the lower uv
  const nearU = uLo > 0 ? uLo : (uvLead < 0 ? -uvLead : 0);       // 0 when the segment straddles centre
  return clamp01((Math.hypot(p, nearU) - clearR) / fadeW);
}

export const feel = {
  name: 'feel',

  init(ctx) {
    // Release old subscriptions and any legacy feedback lease before replacing owners.
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.timeEffects = ctx.timeEffects || createTimeEffects(this.state);
    this.timeEffects.clear(BEAT_TIME_SOURCE); // release a legacy lease on hot re-init
    // live state
    this._beatTimer = 0; // presentation sequencing only; never controls simulation time
    this._deathBellFrameHoldS = 0; // framebuffer lease, drained only by presentation frameDt
    this._swarmHeroHoldCooldownS = 0;
    this._pendingSwarmBossBeat = null;
    this._collisionHitstopCooldown = 0; // remaining real-time seconds before another collision beat
    this._armedCollisionDeltaV = 0;     // deltaV that armed the current cooldown (upgrade gate)
    this._pendingCollisionFeel = null;  // strongest contact this frame, from either receipt source
    this._collisionFeelScratch = {};
    this._collisionFeelContext = {};
    this._weaponKickScratch = {};   // retained out for resolveWeaponImpactKick (no per-hit object)
    this._armedCollisionTick = null;
    this._armedCollisionAId = null;
    this._armedCollisionBId = null;
    this._chainBeats = new Map();   // causal rootId -> { bodies:Set, fired, lastTick } — F9 once-per-chain
    this._chainBeatQueued = 0;      // extra dip seconds owed to a chain's third-body contact
    this._unsubs = [];              // _subscribe listener offs — drained by destroy()
    this._velocityDriveScratch = {};
    this._legacyDriveScratch = {};
    this._regionCrossfadeScratch = {};
    this._fovPunch = 0;       // envelope: authored punch amplitude (deg), may stack
    this._fovPunchApplied = 0; // what the PerspectiveCamera actually carries (rise-rate limited)
    this._vig = 0;            // current vignette opacity (0..1)
    this._vigTarget = 0;      // pending swell peak under a stretched (reduced) vignette profile
    this._vigHoldS = 0;       // seconds the stretched wash stays at peak after the latest hit
    this._vigStep = { level: 0, target: 0, hold: 0 };
    this._hullCritEl = null;
    this._hullCritOn = false;
    this._hullCritDepth = 0;
    this._bodyImpactCompression = createBodyImpactCompressionBook();
    if (this.state && this.state.render) {
      this.state.render.bodyImpactCompression = this._bodyImpactCompression;
    }
    // (FOV base is derived live from settings.video.fov each frame — no cached field, so the FOV
    // slider and the punch never fight.)

    this._vigEl = null;
    this._injectStyle();
    this._mountVignette();
    this._subscribe();
  },

  // Teardown releases a legacy lease and all tracked listeners. Pending visual beats
  // are reset so an old session cannot leak feedback into the next one.
  destroy() {
    this._deathBellFrameHoldS = 0;
    if (this._bodyImpactCompression) this._bodyImpactCompression.clear();
    if (this.state?.render) {
      this.state.render.combatPaceVignette = 0;
      this.state.render.combatPaceEffect = 0;
      if (this.state.render.bodyImpactCompression === this._bodyImpactCompression) {
        this.state.render.bodyImpactCompression = null;
      }
    }
    if (this._chainBeats) {
      this._resetHitStop();
    } else {
      if (this.timeEffects && typeof this.timeEffects.clear === 'function') {
        this.timeEffects.clear(BEAT_TIME_SOURCE);
      }
    }
    if (Array.isArray(this._unsubs)) {
      for (const off of this._unsubs) {
        if (typeof off === 'function') off();
      }
      this._unsubs = [];
    }
    // init() nulls the refs and re-mounts; a node the ref forgot stays connected forever —
    // worst case a mid-flash vignette pins its last opacity as a permanent red wash.
    for (const key of ['_vigEl', '_hullCritEl', '_slCanvas', '_edgeEl']) {
      const node = this[key];
      if (node) {
        try { node.remove(); } catch (_) { /* detached */ }
        this[key] = null;
      }
    }
    this._hullCritOn = false;
  },

  _injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const s = document.createElement('style');
    s.id = STYLE_ID;
    // Pointer-events:none so the vignette never blocks clicks. Mix-blend:screen reads as a flash
    // over the dark space backdrop instead of muddying it.
    s.textContent = `
#sf-feel-vig { position:absolute; inset:0; z-index:1200; pointer-events:none; opacity:0;
  mix-blend-mode:screen; transition:none; }
.sf-feel-vig--hit   { background:radial-gradient(circle at 50% 55%, rgba(255,90,70,0) 45%, rgba(255,60,50,1) 100%); }
.sf-feel-vig--death { background:radial-gradient(circle at 50% 50%, rgba(255,30,50,0) 25%, rgba(255,20,40,1) 100%); }
#sf-feel-edge { position:absolute; inset:0; z-index:1199; pointer-events:none; opacity:0;
  mix-blend-mode:screen; transition:none; }
#sf-speed-lines { position:absolute; inset:0; z-index:1201; pointer-events:none; opacity:0; }
/* Persistent low-hull heartbeat — distinct from the hit vignette above (one-shot decay). A red
   edge with a lub-dub double swell on a 1.5s cycle; --crit scales depth as hull approaches zero.
   Under reduced motion/flash it holds a steady edge tint instead of beating. */
#sf-hull-crit { position:absolute; inset:0; z-index:1199; pointer-events:none; opacity:0;
  background:radial-gradient(ellipse at 50% 52%, rgba(255,40,30,0) 58%, rgba(255,45,35,.9) 100%);
  display:none; }
#sf-hull-crit.on { display:block; animation:sf-hull-beat 1.5s ease-in-out infinite; }
@keyframes sf-hull-beat {
  0%, 100% { opacity:calc(var(--crit, 1) * .10); }
  9%  { opacity:calc(var(--crit, 1) * .30); }
  18% { opacity:calc(var(--crit, 1) * .16); }
  27% { opacity:calc(var(--crit, 1) * .24); }
  45% { opacity:calc(var(--crit, 1) * .10); }
}
html.sf-reduce-motion #sf-hull-crit.on, html.sf-reduce-flash #sf-hull-crit.on {
  animation:none; opacity:calc(var(--crit, 1) * .14); }
    `;
    document.head.appendChild(s);
  },

  _mountVignette() {
    this._ensureVignette();
    this._ensureHullCrit();
    this._mountSpeedLines();
  },

  _ensureVignette() {
    if (this._vigEl && this._vigEl.isConnected) return this._vigEl;
    // Mount under #hud (the always-present flight overlay) so it inherits the HUD layering and
    // is naturally hidden when the HUD is hidden (docked/modal). Falls back to body.
    const root = document.getElementById('hud') || document.body;
    const el = document.createElement('div');
    el.id = 'sf-feel-vig';
    el.className = 'sf-feel-vig';
    el.style.display = 'none';
    root.appendChild(el);
    this._vigEl = el;
    return el;
  },

  _ensureHullCrit() {
    if (this._hullCritEl && this._hullCritEl.isConnected) return this._hullCritEl;
    const root = document.getElementById('hud') || document.body;
    const el = document.createElement('div');
    el.id = 'sf-hull-crit';
    root.appendChild(el);
    this._hullCritEl = el;
    return el;
  },

  _mountSpeedLines() {
    if (this._slCanvas && this._slCanvas.isConnected) return;
    const root = document.getElementById('hud') || document.body;
    const cvs = document.createElement('canvas');
    cvs.id = 'sf-speed-lines';
    root.appendChild(cvs);
    this._slCanvas = cvs;
    this._slCtx = cvs.getContext('2d');
    this._slOpacity = 0;      // current smooth-damped opacity
    this._slW = 0;             // cached canvas width
    this._slH = 0;             // cached canvas height
    this._slGrain = 0;         // current smooth-damped band-3 field opacity
    this._grainU = 0;          // grain scroll phase, px along the flow axis
    this._grainPattern = null; // rebuilt against the new context — a pattern outlives its canvas
    // Quiet settled flight: speed-line overlay still paid governed-combat resolve +
    // speedLineDrive + region + publishVelocityLanguage every tick at opacity/grain
    // floor. Latch after first silent publish; cheap speed/boost/physics wake.
    // Soft-GPU fps not claimed. Picture unchanged (overlay already opacity 0).
    this._speedLinesQuietIdle = false;
    this._speedLinesQuietMaxSpd = 1;
  },


  // Cheap dirty wake for quiet speed-lines latch — speed / boost / physicsEarned only.
  // False-wake falls through to one full update (and re-latches when still silent).
  // Soft-GPU fps not claimed.
  _speedLinesQuietMaybeAwake() {
    const ents = this.state && this.state.entities;
    const pid = this.state && this.state.playerId;
    const player = ents && pid != null ? ents.get(pid) : null;
    if (!player || !player.vel) return false;
    if (player.flags && player.flags.boosting) return true;
    if (player._flightFrame && player._flightFrame.governor
      && player._flightFrame.governor.physicsEarned === true) return true;
    const speed = Math.hypot(player.vel.x || 0, player.vel.z || 0);
    const maxSpd = this._speedLinesQuietMaxSpd > 0
      ? this._speedLinesQuietMaxSpd
      : Math.max(1, player.maxSpeed || 1);
    // Early wake slightly below VL_WAKE_AT so the first non-silent drive frame
    // still runs the full producer before streaks appear.
    return speed > maxSpd * VL_WAKE_AT * 0.85;
  },

  // CX-019 hard law: zero camera shake. Redline reads through audio, velocity streaks, and hull
  // cues — never camera trauma.
  _updateRedlineShake() {
    this._redlineHoldS = 0;
  },

  _updateSpeedLines(frameDt) {
    // Ensure canvas is mounted
    if (!this._slCanvas || !this._slCanvas.isConnected) {
      this._mountSpeedLines();
    }
    const cvs = this._slCanvas;
    const ctx = this._slCtx;
    if (!cvs || !ctx) return;

    // Quiet settled flight: speed-line overlay still paid governed-combat resolve +
    // speedLineDrive + region + publishVelocityLanguage every tick at opacity/grain
    // floor. Latch after first silent publish; cheap speed/boost/physics wake.
    // Soft-GPU fps not claimed. Picture unchanged (overlay already opacity 0).
    // Loading / photo-hide must not stay latched — those paths still need a fresh
    // band-0 publish so the background never keeps a stale flight record.
    if (this._speedLinesQuietIdle) {
      const mode = this.state && this.state.mode;
      // Inline photo-mode probe — photoModeFeelPresentation allocates a record.
      const photoHide = !!(this.state && this.state.render && this.state.render.photoMode
        && this.state.render.photoMode.active);
      if (mode === 'loading' || photoHide) {
        this._speedLinesQuietIdle = false;
      } else if (!this._speedLinesQuietMaybeAwake()) {
        return;
      } else {
        this._speedLinesQuietIdle = false;
      }
    }

    // Resolve player entity
    const ents = this.state.entities;
    const pid = this.state.playerId;
    const player = ents && pid != null ? ents.get(pid) : null;

    let boosting = false;
    let dirX = 0, dirY = -1;    // default fall-back: drift downward like light rain
    let speed = 0, maxSpd = 1;

    if (player && player.vel) {
      const vel = player.vel;
      speed = Math.hypot(vel.x, vel.z);
      // B3: the owner-bound exceptional-speed record (and the streaks) key to governed combat
      // speed. `player.maxSpeed` is ships.js's derived stat and does not move with the drive catalog.
      maxSpd = Math.max(
        1,
        resolveGovernedCombatSpeed(player, this.state, player.maxSpeed || 1),
      );
      boosting = !!(player.flags && player.flags.boosting);

      // Project world velocity onto the camera view plane analytically.
      // The chase camera is fixed in yaw, offset behind and above the player.
      // World +X maps to screen -X (left), world +Z maps to screen -Y (up) scaled by sin(tilt).
      // Canvas Y is inverted relative to screen Y, so we negate the vertical component.
      const camState = this.state.camera || {};
      const tiltDeg = camState.tilt || 60;
      const tiltScale = Math.sin(tiltDeg * Math.PI / 180);
      const sx = -vel.x;
      const sy = -(vel.z * tiltScale);
      const dlen = Math.hypot(sx, sy);
      if (dlen > 0.0001) {
        // dir points toward where the ship is going on the canvas;
        // streaks move opposite (particles slide past the ship).
        dirX = sx / dlen;
        dirY = sy / dlen;
      }
    }

    const mr = this.state.settings && this.state.settings.video && this.state.settings.video.motionReduce;
    const physicsEarned = !!(player && player._flightFrame && player._flightFrame.governor
      && player._flightFrame.governor.physicsEarned === true);
    // The live/browser and compatibility drives have different shapes, so each gets one retained
    // record. A runtime kill-switch toggle cannot leave band-only fields on the legacy record.
    const driveScratch = velocityLanguageFlag('bands')
      ? (this._velocityDriveScratch || (this._velocityDriveScratch = {}))
      : (this._legacyDriveScratch || (this._legacyDriveScratch = {}));
    const drive = speedLineDrive(speed, maxSpd, boosting, mr, physicsEarned, driveScratch);

    // Region volumes (D7, second half). `player.pos` is GLOBAL (`global_v1`) — world.js spawns
    // entities through `_toGlobal`, and the render frame membrane converts to the rebased draw frame
    // only at draw time. Resolving the crossfade HERE, from the one position we know is global, is
    // what lets the background consume it without ever seeing a frame-local coordinate: the render
    // frame rebases every 8192 WU, and a region blend keyed on a rebasing frame would jump.
    let region = null;
    if (velocityLanguageFlag('regionVolumes') && player && player.pos) {
      const regionScratch = this._regionCrossfadeScratch || (this._regionCrossfadeScratch = {});
      region = resolveRegionCrossfade(player.pos, null, regionScratch);
    }

    // ONE PRODUCER. Published before every early return below, so a consumer never sees a stale
    // record just because the overlay happened to be silent this frame — "silent" is itself the
    // band-0 signal the background needs in order to stop streaming.
    publishVelocityLanguage(this.state, drive, region);

    // Nothing is drawn behind the loading shell: overlay work there cost 1.8 s of main thread during
    // New Game loading (2026-09-13 launch profile). The publish above still runs, so the background
    // keeps receiving its velocity-language record.
    if (this.state.mode === 'loading') {
      if (this._streaks) this._streaks.length = 0;
      this._slOpacity = 0;
      this._slGrain = 0;
      if (cvs.style.opacity !== '0') cvs.style.opacity = '0';
      this._speedLinesQuietIdle = false;
      return;
    }

    // The flight HUD is hidden while a modal, dock, or fulfillment blackout owns the screen. Keep
    // publishing the velocity-language record above so the retained world producer does not go
    // stale, but do not repaint a full viewport behind an invisible HUD. Reset the presentation
    // latch so the first visible frame after resume recomputes from live speed/boost state.
    const ui = this.state.ui || {};
    const stack = ui.screenStack || ui.screens;
    const flightSurfaceHidden = this.state.mode !== 'flight'
      || ui.docked === true
      || ui.fulfillmentBlackoutActive === true
      || !!(stack && stack.length > 0);
    if (flightSurfaceHidden) {
      if (this._streaks) this._streaks.length = 0;
      this._slOpacity = 0;
      this._slGrain = 0;
      this._slSkippedLast = false;
      if (cvs.style.opacity !== '0') cvs.style.opacity = '0';
      this._speedLinesQuietIdle = false;
      return;
    }

    if (photoModeFeelPresentation(this.state).hideSpeedLines) {
      if (this._streaks) this._streaks.length = 0;
      if (cvs.style.opacity !== '0') cvs.style.opacity = '0';
      this._speedLinesQuietIdle = false;
      return;
    }

    // Smooth-damp toward target (rate 8 = responsive but not jarring). Re-clamped after the damp
    // because damp() returns NaN for a NaN dt, and a NaN opacity here would poison every gradient.
    this._slOpacity = clampTo(damp(this._slOpacity, drive.targetOpacity, 8, frameDt), SL_OPACITY_MAX);

    // Grain is a separate extreme-speed channel. It joins the luminous wake rather than replacing
    // it, and remains independently damped so either channel can cross its visibility floor cleanly.
    const grain = clampTo(drive.grain || 0, 1);
    this._slGrain = clampTo(damp(this._slGrain || 0, grain, 4, frameDt), 1);

    if (this._slOpacity <= 0.01 && this._slGrain <= 0.002) {
      if (this._streaks) this._streaks.length = 0;   // reset so streaks re-seed on next burst
      if (cvs.style.opacity !== '0') cvs.style.opacity = '0';
      this._slSkippedLast = false;
      // Fully idle silent (opacity/grain floor, no wake) → quiet latch.
      this._speedLinesQuietMaxSpd = maxSpd;
      if (!this._speedLinesQuietMaybeAwake()) {
        this._speedLinesQuietIdle = true;
      }
      return;
    }

    const lastPresent = this.state && this.state.render && this.state.render.lastPresentDtMs;
    if (!shouldRedrawAfterLatePresent(lastPresent, this._slSkippedLast === true)) {
      this._slSkippedLast = true;
      return;
    }
    this._slSkippedLast = false;

    // Sync canvas size to window (only on change to avoid clearing needlessly)
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (this._slW !== w || this._slH !== h) {
      cvs.width = w; cvs.height = h; this._slW = w; this._slH = h;
    }
    cvs.style.opacity = '1';
    ctx.clearRect(0, 0, w, h);

    // Directional lateral speed streaks.
    // Instead of a radial starburst (which reads as forward-into-screen warp), streaks stream
    // opposite to the ship's screen-space travel direction. This makes the top-down camera read
    // "the world is sliding past the ship" rather than "the ship is tunneling into the monitor".
    const flowX = -dirX;            // streaks move opposite to travel
    const flowY = -dirY;
    const perpX = -flowY;           // perpendicular axis in screen space
    const perpY = flowX;
    const cx = w * 0.5, cy = h * 0.5;
    const span = Math.max(w, h) * 0.55;

    if (!this._streaks) this._streaks = [];
    const want = drive.count;
    while (this._streaks.length < want) this._streaks.push(fillSpeedLineStreak({}, false, span, w, h));
    if (this._streaks.length > want) this._streaks.length = want;

    const flowSpeed = drive.flowSpeed;
    const lenScale = drive.lenScale;
    // The live language supplies its own filament/sheath stroke weight; the legacy branch keeps its
    // boost-only widening.
    const widthMul = Number.isFinite(drive.widthScale) ? drive.widthScale : (boosting ? 1.4 : 1.0);
    // The live language uses bounded screen compositing: luminous overlap without the legacy
    // unbounded additive sum. Only the compatibility branch retains `lighter`.
    const composite = drive.composite === VL_COMPOSITE ? VL_COMPOSITE : 'lighter';
    const banded = composite === VL_COMPOSITE;
    // Centre-exclusion radii, hoisted out of the per-streak loop.
    const minDim = Math.min(w, h);
    const clearR = minDim * SL_CLEAR_R;
    const clearFade = minDim * SL_CLEAR_FADE;

    ctx.globalCompositeOperation = composite;
    ctx.lineCap = 'round';
    // If the overlay is below the visibility floor, skip the streak pass wholesale rather than walking the array
    // to reject every stroke individually. Iterating a shared frozen empty array keeps the skip
    // allocation-free and, unlike an `if (...) for (...)` prefix, cannot be misread as guarding only
    // the first statement of a loop body this long.
    for (const s of this._slOpacity > 0.01 ? this._streaks : SL_NO_STREAKS) {
      // Advance the streak along the flow direction (opposite to ship travel).
      s.uv += flowSpeed * frameDt * s.v;

      // Recycle when the streak has crossed the screen far enough behind the ship.
      // We keep a generous margin so streaks can start well ahead of the player and finish well behind.
      if (s.uv > span * 1.35 || s.uv < -span * 1.35 ||
          s.p < -span * 1.35 || s.p > span * 1.35) {
        fillSpeedLineStreak(s, true, span, w, h);
      }

      // Streak endpoints in screen space.
      // uv = signed distance along flow axis from screen center.
      // p  = signed distance along perpendicular axis from flow axis.
      const leadX = cx + s.uv * flowX + s.p * perpX;
      const leadY = cy + s.uv * flowY + s.p * perpY;
      const tailLen = Math.min(0.82 * h, s.len * lenScale * h);   // long, but never a full-screen wipe
      const tailX = leadX - tailLen * flowX;
      const tailY = leadY - tailLen * flowY;

      // Fade in near spawn, fade out near recycle, plus distance-from-center bias so the
      // effect is strongest where the ship is.
      const travelled = Math.abs(s.uv - s.spawnU);
      const edgeFade = Math.min(1, travelled / (span * 0.12)) *
                       Math.max(0, 1 - Math.max(0, (travelled - span * 0.75) / (span * 0.35)));
      const centerBias = 1.0 - Math.min(1, Math.hypot(s.p, s.uv) / (span * 1.1));
      // centerBias makes the effect strongest exactly where the ship is, which is also where the
      // player needs to read the reticle and the tracked destination. The gate wins over the bias:
      // inside the clear radius a streak contributes nothing at all.
      const centerClear = speedLineCenterGate(s.uv, tailLen, s.p, clearR, clearFade);
      const a = clampTo(this._slOpacity * s.b * edgeFade * (0.55 + 0.45 * centerBias) * centerClear, SL_ALPHA_MAX);
      if (a <= 0.012) continue;

      if (!(tailLen > 0.001)) continue;
      // Saturated ion sheath into a white-hot filament head (banded) / pale blue wake (plain).
      // Screen compositing preserves the colored body while allowing overlaps to read as
      // emitted light. One cached unit gradient per (palette, alpha bucket); the transform maps
      // it onto this streak's tail->lead segment — columns are the orthonormal basis scaled by
      // tailLen, so the stroke stays round-capped and only lineWidth needs descaling.
      const ddx = leadX - tailX;
      const ddy = leadY - tailY;
      const grad = speedLineStreakGradient(
        ctx, banded ? 1 : 0, banded ? SL_STREAK_STOPS_BANDED : SL_STREAK_STOPS_PLAIN, a);
      ctx.save();
      ctx.transform(ddx, ddy, -ddy, ddx, tailX, tailY);
      ctx.strokeStyle = grad;
      ctx.lineWidth = (s.w * widthMul) / tailLen;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(1, 0); ctx.stroke();
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-over';

    // ---- extreme-speed field layer ----
    if (this._slGrain > 0.002) this._drawGrainField(ctx, w, h, flowX, flowY, frameDt);
  },

  // Barely-there full-screen directional grain layered under the long wake at extreme velocity.
  //
  // THIS IS EXPLICITLY NOT A VIGNETTE. The user has rejected the visor/cockpit framing twice, and a
  // radial or peripheral falloff is that framing regardless of what it is called. The grain is
  // UNIFORM: one tiled pattern filling the whole viewport at a single opacity, with no radius, no
  // edge term and no centre bias anywhere in this function. It scrolls along the flow axis, so it
  // reads as the medium itself shearing past — a field, not a frame around the player's head.
  _drawGrainField(ctx, w, h, flowX, flowY, frameDt) {
    const pattern = this._ensureGrainPattern(ctx);
    if (!pattern) return;

    // Scroll offset integrated per frame rather than derived from position, so the field never jumps
    // when the speed band changes: the RATE changes, the phase stays continuous.
    const dt = Number.isFinite(frameDt) ? frameDt : 0;
    this._grainU = ((this._grainU || 0) + GRAIN_SCROLL_PX_S * dt) % GRAIN_TILE;

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = this._slGrain;
    // Translate the pattern along the flow axis. The tile wraps, so the modulo above keeps the
    // translation bounded no matter how long the burn lasts.
    ctx.translate(-flowX * this._grainU, -flowY * this._grainU);
    ctx.fillStyle = pattern;
    // Overfill by one tile in every direction to cover the translation.
    ctx.fillRect(-GRAIN_TILE, -GRAIN_TILE, w + GRAIN_TILE * 2, h + GRAIN_TILE * 2);
    ctx.restore();
  },

  // The grain tile, baked once. Anisotropic on purpose: short strokes rather than round dots, so the
  // field has a grain DIRECTION even before it is translated.
  _ensureGrainPattern(ctx) {
    if (this._grainPattern) return this._grainPattern;
    const tile = document.createElement('canvas');
    tile.width = GRAIN_TILE;
    tile.height = GRAIN_TILE;
    const tctx = tile.getContext && tile.getContext('2d');
    if (!tctx) return null;
    const C = VL_COLOR.grain;
    tctx.lineCap = 'butt';
    // Deterministic hash rather than Math.random: the grain must be identical on every boot, or a
    // screenshot comparison of the background sees noise that is not the thing it is measuring.
    let s = 0x9e3779b9 >>> 0;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < 220; i++) {
      const x = rnd() * GRAIN_TILE;
      const y = rnd() * GRAIN_TILE;
      const len = 2 + rnd() * 5;
      // Both lighter AND darker specks around the mean, so the field reads as grain rather than as
      // a uniform brightening — a flat lift would just be additive white saturation by another name.
      const dark = rnd() < 0.45;
      const a = 0.10 + rnd() * 0.28;
      tctx.strokeStyle = dark
        ? `rgba(12,14,18,${a.toFixed(3)})`
        : `rgba(${C.r},${C.g},${C.b},${a.toFixed(3)})`;
      tctx.lineWidth = 0.6 + rnd() * 0.9;
      tctx.beginPath();
      tctx.moveTo(x, y);
      tctx.lineTo(x + len, y);      // horizontal strokes; the caller rotates the FIELD, not the tile
      tctx.stroke();
    }
    this._grainPattern = ctx.createPattern(tile, 'repeat');
    return this._grainPattern;
  },

  // One lateral streak in screen-space coordinates.
  // uv  = signed distance along the flow axis from screen center.
  // p   = signed distance along the perpendicular axis from the flow axis.
  // len = streak length as a fraction of screen height.
  _newStreak(spawnCenter, span) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (spawnCenter) {
      // Spawn ahead of center (negative uv) with a random lateral offset, so the streak still
      // sweeps past the ship. uv = 0 is screen center; positive uv moves with the flow (behind the
      // ship). The spread runs across the whole approach stretch rather than the old narrow
      // 0.08..0.43 band: at high flow speed every streak recycles almost every frame, so a narrow
      // band put the entire field inside one stripe of screen — the "streaks cluster at the top"
      // artifact. The 1.05 outer bound is set by edgeFade, which extinguishes a streak once it has
      // travelled 1.10 * span; spawning further out would kill it before it ever reached the ship.
      const uv = -(0.08 + Math.random() * 0.97) * span;
      return {
        uv,
        // Same value, not a second independent draw. They used to diverge, so `travelled` started
        // at a random offset and a recycled streak popped straight in at full brightness instead of
        // fading up — the other half of the high-speed glare.
        spawnU: uv,
        p: (Math.random() - 0.5) * Math.max(w, h) * 0.95,
        v: 0.65 + Math.random() * 0.85,
        len: 0.10 + Math.random() * 0.18,
        b: 0.40 + Math.random() * 0.55,
        w: 0.7 + Math.random() * 1.5,
      };
    }
    // Distribute across the screen so the first frame isn't empty.
    // `spawnU` mirrors `uv` here for the same reason it does in the recycle branch above: `travelled`
    // is measured as |uv - spawnU|, so two independent draws start a brand-new streak mid-fade. With
    // both ends of the span in play the expected offset is ~0.53 * span, well past the 0.12 * span
    // fade-in ramp, so the streak popped in at full brightness (and a minority drew past the
    // 1.10 * span extinction point and were born invisible). The pool grows with speed
    // (`drive.count`), so this branch runs on every acceleration — not just the first frame.
    const uv = (Math.random() - 0.5) * span * 1.6;
    return {
      uv,
      spawnU: uv,
      p: (Math.random() - 0.5) * Math.max(w, h) * 1.1,
      v: 0.65 + Math.random() * 0.85,
      len: 0.10 + Math.random() * 0.18,
      b: 0.40 + Math.random() * 0.55,
      w: 0.7 + Math.random() * 1.5,
    };
  },

  _subscribe() {
    const state = this.state;
    // Every subscription is tracked so destroy()/re-init can finish through the old bus instead
    // of stacking duplicate listeners — each duplicate would re-run _trigger and friends per
    // event (double FOV punch, double vignette) and could write a stale-bus event into the new
    // time-effects service.
    const bus = { on: (event, fn, opts) => {
      const off = this.bus.on(event, fn, opts);
      (this._unsubs ||= []).push(off);
      return off;
    } };

    const clearHitStop = () => {
      this._resetHitStop();
      this._deathBellFrameHoldS = 0;
      this._swarmHeroHoldCooldownS = 0;
      if (this._bodyImpactCompression) this._bodyImpactCompression.clear();
    };
    bus.on('sim:pause', () => {
      this._resetHitStop();
      // The ordinary after-action screen pauses immediately after this occurrence.
      // Retain its last flight picture for the bell; other pauses cancel the lease.
      const stack = state.ui && state.ui.screenStack;
      if (!Array.isArray(stack) || stack.length !== 1 || stack[0] !== 'gameOver') this._deathBellFrameHoldS = 0;
    });
    bus.on('game:new', clearHitStop);
    bus.on('save:restoring', clearHitStop);
    bus.on('save:loaded', clearHitStop);
    bus.on('game:over:dismissed', () => { this._deathBellFrameHoldS = 0; });
    bus.on('mode:changed', () => { this.isDeathBellFrameHeld(state); });
    bus.on('run:started', () => {
      this._pendingSwarmBossBeat = null;
      this._swarmHeroHoldCooldownS = 0;
      if (this._bodyImpactCompression) this._bodyImpactCompression.clear();
    });
    bus.on('run:ended', () => {
      this._pendingSwarmBossBeat = null;
      if (this._bodyImpactCompression) this._bodyImpactCompression.clear();
    });
    bus.on('swarm:bossDown', (payload) => {
      const run = state.run;
      if (run?.kind !== 'survival' || !isSwarmRuleset(run.ruleset) || payload?.wave !== run.wave) return;
      if (this._swarmHeroHoldCooldownS > 0) return;
      this._pendingSwarmBossBeat = run.wave;
    });
    // CX-113 — the Iron Maw's hull takes the swallow as a drawn 6% swell on the same squash
    // owner as CX-018 gap 1. Firebox flare and seam fire are the overlay's own receipt.
    bus.on('capitalBoss:mawSwallowed', (payload) => {
      if (!payload || payload.bossId == null) return;
      if (this._bodyImpactCompression) {
        this._bodyImpactCompression.recordSwell(payload.bossId, 0.35, 0.06);
      }
    });
    bus.on('special500:deathBell', (payload) => {
      if (!payload || typeof payload.stationId !== 'string' || !Number.isFinite(payload.at)) return;
      this._deathBellFrameHoldS = DEATH_BELL_FRAME_HOLD_S;
      this.isDeathBellFrameHeld(state); // reject an old occurrence on a different route
    });

    const committedImpact = (fn) => (p) => {
      if (p?.reliableGameplayFact === true) return;
      fn(p);
    };
    // Spec2/02 §3 exact feel rules: shield-break 40 ms hit-stop + 0.3 trauma if player involved;
    // armor/hull hits get NO hit-stop (only trauma for player-as-target); big damage gets a micro dip.
    bus.on('combat:damage', committedImpact((p) => {
      if (!p) return;
      this._onPlayerBlow(p);
      if (p.origin && p.origin.kind === 'collision') return;
      const playerId = state.playerId;
      const isPlayer = p.isPlayer || (playerId != null && p.targetId === playerId);
      const playerInvolved = isPlayer || (playerId != null && p.attackerId === playerId);
      // Remote NPC combat must not renew a global time dip or punch the player's camera.
      if (!playerInvolved) return;
      const ctrl = this.state.render && this.state.render.cameraCtrl;
      const mr = !!(this.state.settings && this.state.settings.video && this.state.settings.video.motionReduce);
      // The player's own shot answers through ONE camera channel: the bounded directional kick
      // and its short hold. The target-side kinetic crunch / shield-break / armor / hull beats
      // would stack a zoom punch and trauma onto the player's own aim, so they are suppressed for
      // a player-caused hit. A hit ON the player (or self-damage) still takes the full response.
      const playerCaused = playerId != null && p.attackerId === playerId
        && p.targetId !== playerId && !p.isPlayer;
      if (playerCaused) {
        const kick = resolveWeaponImpactKick(p, {
          motionReduce: mr,
          mode: this.state.mode,
          photoMode: photoModeFeelPresentation(this.state).silencePunch,
          playerId,
          state: this.state,
        }, this._weaponKickScratch);
        this._applyWeaponKick(kick);
        return;
      }
      const crunch = resolveKineticCrunch(p, {
        motionReduce: mr,
        mode: this.state.mode,
        photoMode: photoModeFeelPresentation(this.state).silencePunch,
        playerId: state.playerId,
        state: this.state,
      });

      if (p.brokeShield) {
        const fov = isPlayer ? FOV_PUNCH_HEAVY : FOV_PUNCH_HEAVY * 0.4;
        this._trigger(HS_SHIELD_BREAK, fov, isPlayer ? VIG_HEAVY : 0, isPlayer ? 'hit' : null, 'hitFov');
        // OVH-06a: no trauma here - a hard blow's kick and edge pulse come from _onPlayerBlow.
        // Heavy kinetic/explosive shield strikes also get the presentation crunch. FOV is
        // already punched by the shield-break beat; the hold + extra trauma are the mass term.
        if (crunch) this._applyKineticCrunch(crunch, { fovScale: 0.35, traumaScale: 1 });
        return;
      }
      if (crunch) {
        this._applyKineticCrunch(crunch);
        if (isPlayer) {
          this._trigger(0, 0, VIG_HEAVY * (p.hullHit ? 0.6 : 0.45), 'hit');
        }
        return;
      }
      if (p.armorHit) {
        const fov = isPlayer ? FOV_PUNCH_HEAVY * 0.7 : FOV_PUNCH_HEAVY * 0.3;
        this._trigger(HS_ARMOR_HIT, fov, isPlayer ? VIG_HEAVY * 0.6 : 0, isPlayer ? 'hit' : null, 'hitFov');
        return;
      }
      if (p.hullHit) {
        const fov = isPlayer ? FOV_PUNCH_HEAVY * 0.7 : FOV_PUNCH_HEAVY * 0.3;
        this._trigger(HS_HULL_HIT, fov, isPlayer ? VIG_HEAVY * 0.6 : 0, isPlayer ? 'hit' : null, 'hitFov');
        return;
      }

      const big = (p.amount >= 25) || p.killing;
      if (!big) return;
      const dur = isPlayer ? HS_HEAVY * 1.3 : HS_HEAVY * 0.6;
      const fov = isPlayer ? FOV_PUNCH_HEAVY : FOV_PUNCH_HEAVY * 0.4;
      this._trigger(dur, fov, isPlayer ? VIG_HEAVY : 0, isPlayer ? 'hit' : null, 'hitFov');
    }), { committedPresentation: true });

    // Spec2/02 §3: small kill = 60 ms hit-stop + kill-cam kiss; capital kill = 0.5 trauma scaled
    // 1/d² (max 0.5 at ≤ 400 wu) + 800 ms hit-stop window. Player involvement required for the kiss.
    bus.on('entity:killed', committedImpact((p) => {
      if (!p) return;
      const playerInvolved = (p.killerId === state.playerId) || (p.id === state.playerId);
      const ctrl = this.state.render && this.state.render.cameraCtrl;
      const isCapital = p.capital || /capital|flagship|cruiser|gunship/i.test(String(p.victimClass || p.type || '')) || (p.radius || 0) >= 55;
      // OVH-06a hero beat: a thrown body (or the whip) killing a heavy. Swarm heavies such as the
      // Bruiser are not capitals, so the beat keys on mass too (agy2 delta review).
      const throwKill = p.cause === 'massline_whip' || p.impactorId != null;
      const heavyThrowKill = throwKill && (isCapital || victimAcousticMass(p, state) >= THROW_KILL_HEAVY_MASS);
      const run = state.run;
      const swarm = run?.kind === 'survival' && isSwarmRuleset(run.ruleset);
      if (!playerInvolved) {
        // Remote NPC kills stay silent at the camera; a local off-player kill keeps the small
        // world-event punch so nearby action remains readable without stealing the beat.
        if (!killCameraIsMeaningfullyNearby(state, p.pos)) return;
        this._trigger(0, FOV_PUNCH_KILL * 0.3, 0, null, 'killFov');
        return;
      }
      if (isCapital) {
        // Trauma falls off with distance² from the kill.
        const player = state.entities && state.entities.get(state.playerId);
        let trauma = 0.5;
        if (player && p.pos) {
          const d2 = (player.pos.x - p.pos.x) ** 2 + (player.pos.z - p.pos.z) ** 2;
          trauma = d2 <= 400 * 400 ? 0.5 : Math.min(0.5, 0.5 * ((400 * 400) / d2));
        }
        // VANQUISH-1: kills never shake the screen. The scale beat is the kill-cam push, light,
        // fire and audio; no trauma is added here, even for a thrown-heavy hero kill.
        void trauma;
        // killCam's cause already freezes the hero frame; hold here only without a kill cam.
        if (throwKill && !(ctrl && typeof ctrl.killCam === 'function')) this._holdCameraBeat(HS_CAMERA_HOLD_MAX, 'throwKillHeavy');
        this._trigger(HS_CAPITAL_KILL, FOV_PUNCH_KILL, 0, null, 'killFov');
        // FB-084: the capital tier of the weight-keyed kill beat (deep push + hold), keyed on
        // the same acoustic mass the kill audio resolves.
        if (ctrl && typeof ctrl.killCam === 'function') {
          ctrl.killCam(victimAcousticMass(p, state), {
            capital: true,
            direction: p.presentation && p.presentation.direction,
            cause: throwKill ? 'throwKillHeavy' : 'kill',
            hold: !swarm,
          });
        }
        return;
      }
      // Small kill: short hit-stop + camera beat, now weighted (FB-084): the light tier nudges
      // along the kill direction the presentation receipt carries (G18-03); medium+ keeps the
      // zoom beat by the mass law.
      this._trigger(HS_KILL, FOV_PUNCH_KILL, 0, null, 'killFov');
      // VANQUISH-1: no kill trauma — a vanquish reads through wreckage, fire, light and sound,
      // never through screen shake.
      if (heavyThrowKill && !(ctrl && typeof ctrl.killCam === 'function')) this._holdCameraBeat(HS_CAMERA_HOLD_MAX, 'throwKillHeavy');
      if (ctrl && typeof ctrl.killCam === 'function') {
        ctrl.killCam(victimAcousticMass(p, state), {
          capital: false,
          ...(heavyThrowKill ? { cause: 'throwKillHeavy' } : null),
          direction: p.presentation && p.presentation.direction,
          hold: !swarm,
        });
      }
    }), { committedPresentation: true });

    // Player death is the single biggest beat in the game — long dip, big FOV punch, red wash,
    // and a death cam (PQ-159.02) so the wreck is a picture, not a cut.
    bus.on('player:death', () => {
      this._trigger(HS_DEATH, FOV_PUNCH_DEATH, VIG_DEATH, 'death', 'deathFov');
      const ctrl = this.state && this.state.render && this.state.render.cameraCtrl;
      if (ctrl && typeof ctrl.deathCam === 'function') ctrl.deathCam();
    });

    // Weapon recoil on the player's own shots. R10 / 03_COMBAT §3.2: recoil is on the ship, never
    // the camera - the cannon or needle nudges the firing hull (weapons.js delivers recoilImpulse
    // through the physical-impulse path), so this listener no longer punches the FOV. The trauma
    // call stays only so the OVH-06a gate records the refusal it already makes for 'recoil'; the
    // shot is felt on the weapon and the target, not on the view.
    bus.on('combat:fire', (p) => {
      if (!p || p.ownerId !== state.playerId) return;
      if (this.state.mode !== 'flight' || !this._modalClear()) return;
      const mr = this.state.settings && this.state.settings.video && this.state.settings.video.motionReduce;
      if (mr) return;
      const recoil = resolveKineticRecoil(p.weaponId, { motionReduce: false, mode: 'flight', state: this.state });
      if (!recoil) return;
      const ctrl = this.state.render && this.state.render.cameraCtrl;
      if (ctrl && typeof ctrl.addTrauma === 'function') ctrl.addTrauma(recoil.trauma, 'recoil');
    }, { committedPresentation: true });

    // Boost pre-kick (F6): the dash fires on the press edge now, so the camera needs its
    // anticipation beat on that same edge — a small forward fov kick that leads the accel
    // overshoot, mirroring the jump chargeStart pattern. The plume/audio halves ride the
    // ship:dash and ship:boostStart events that land on the same tick.
    bus.on('ship:boostPreKick', (p) => {
      if (!p || p.shipId !== state.playerId) return;
      if (this.state.mode !== 'flight' || !this._modalClear()) return;
      const mr = this.state.settings && this.state.settings.video && this.state.settings.video.motionReduce;
      if (mr) return;
      this._postFov(2.0, 'boostFov');
    });

    // Jump / warp camera response. The warp particle VFX + audio already fire on charge→start→arrive,
    // but the camera is completely inert through the signature traversal moment — the single biggest
    // spectacle in the game reads as "particles, no camera". We add a 3-beat fov arc:
    //   chargeStart → small forward fov kick (anticipation, the spool winding up)
    //   start        → bigger fov kick (the warp-out punch)
    //   arrive       → snap-down fov dip then ease + a trauma kick (the drop-out-of-warp thud)
    // All gated on flight + no-modal + motion-reduce like the rest of the feel layer.
    const _warpGate = () => this.state.mode === 'flight' && this._modalClear()
      && !(this.state.settings && this.state.settings.video && this.state.settings.video.motionReduce);
    const _warpCtrl = () => this.state.render && this.state.render.cameraCtrl;
    bus.on('jump:chargeStart', () => {
      if (!_warpGate()) return;
      this._postFov(2.5, 'jumpFov');   // anticipation kick
    });
    bus.on('jump:start', () => {
      if (!_warpGate()) return;
      this._postFov(6.0, 'jumpFov');   // warp-out punch
      const ctrl = _warpCtrl();
      if (ctrl && typeof ctrl.addTrauma === 'function') ctrl.addTrauma(0.18, 'jump');
    });
    bus.on('jump:arrive', (p) => {
      if (!_warpGate()) return;
      // arrival: a brief fov DIP (negative punch) then it eases back — reads as decelerating out of warp.
      // We model the dip as a negative fov offset clamped so the composite never goes below ~0.5° floor.
      this._postFov(-3.0, 'jumpFov');
      const ctrl = _warpCtrl();
      if (ctrl && typeof ctrl.addTrauma === 'function') ctrl.addTrauma(p && p.interdicted ? 0.28 : 0.15, 'jump');
    });

    // Tether snap: 0.25 trauma (spec2/02 §3).
    bus.on('tether:broken', (p) => {
      if (!p) return;
      if (this.state.mode !== 'flight' || !this._modalClear()) return;
      const mr = this.state.settings && this.state.settings.video && this.state.settings.video.motionReduce;
      if (mr) return;
      const ctrl = this.state.render && this.state.render.cameraCtrl;
      if (ctrl && typeof ctrl.addTrauma === 'function') ctrl.addTrauma(0.25, 'strain');
    });

    // Impulse charge detonate: trauma 0.2 at epicenter, 1/d² falloff (spec2/02 §3).
    bus.on('charge:detonated', (p) => {
      if (!p || !p.pos) return;
      if (this.state.mode !== 'flight' || !this._modalClear()) return;
      const mr = this.state.settings && this.state.settings.video && this.state.settings.video.motionReduce;
      if (mr) return;
      const player = state.entities && state.entities.get(state.playerId);
      let trauma = 0.2;
      if (player) {
        const d2 = (player.pos.x - p.pos.x) ** 2 + (player.pos.z - p.pos.z) ** 2;
        trauma = d2 <= 1 ? 0.2 : Math.min(0.2, 0.2 / d2);
      }
      const ctrl = this.state.render && this.state.render.cameraCtrl;
      if (ctrl && typeof ctrl.addTrauma === 'function') ctrl.addTrauma(trauma, 'charge');
    });

    // Consequences can arrive inside physics:impact dispatch or at the deferred contact flush.
    // Both feed one frame-level beat; neither listener writes timeScale or routes damage.
    bus.on('physics:impact', (p) => this._onPhysicsImpact(p), { presentation: true });
    bus.on('emergent:contact', (p) => {
      if (!p || !(p.impulse > 0)) return;
      const deltaV = Number.isFinite(p.deltaV) && p.deltaV > 0
        ? p.deltaV
        : p.impulse / Math.max(1, p.mass || 1);
      this._queueCollisionFeel(
        p,
        deltaV,
        !!p.playerInvolved,
        p.aId,
        p.bId,
        p.impulse,
        p.knockId != null ? p.knockId : p.bId,
        p.otherId != null ? p.otherId : p.aId,
        deltaV,
      );
    });
    bus.on('combat:collisionConsequence', (p) => this._onCollisionConsequence(p));

    // Rated holy-shit moments (PQ-146.03). bulletTime rates `stunt:trickDetected` receipts and
    // publishes `moment:holyShit`; this is the camera/punch consumer — slow-mo, audio stingers
    // and the clip recorder consume the same bus event directly. No score text is ever popped.
    bus.on('moment:holyShit', (p) => this._onMoment(p));

    // Massline UVP fling feel — pure resolveMasslineFeelPunch; motionReduce suppresses vestibular.
    bus.on('tether:releaseRated', (p) => {
      const classification = p && (p.classification || p.tier || p.rating);
      this._applyMasslineFeelPunch({
        type: classification ? `tether.release.${classification}` : 'tether.release',
        rating: classification,
        tier: classification,
      }, p);
    });
    bus.on('massline:tumbled', (p) => {
      const victim = p && state.entities && state.entities.get(p.victimId);
      const important = !!(victim && (
        victim.data && (victim.data.named || victim.data.ace || victim.data.displayName)
        || victim.flags && (victim.flags.named || victim.flags.ace || victim.flags.boss)
        || /ace|named|captain|boss/i.test(String(victim.name || victim.id || ''))
      ));
      this._applyMasslineFeelPunch({
        type: 'massline.tumbled',
        important,
        named: important,
        ace: !!(victim && victim.flags && victim.flags.ace),
      }, p);
    });
    bus.on('massline:tumbleEnd', (p) => {
      this._applyMasslineFeelPunch({ type: 'massline.tumbleEnd' }, p);
    });

    // Child-hull Contact Yield was retired: its old damage/impact/tumble triggers arrive here
    // as squash receipts and are classified by the single body-impact deformation owner.
    bus.on('ship:contactSquash', (p) => {
      if (!p || p.entityId == null) return;
      const tier = resolveContactSquashTier(p.dv, p.mass);
      if (!tier) return;
      this._recordBodyImpactCompression(p.entityId, tier, p.normal, p.pos);
    }, { presentation: true });
    bus.on('tether:whipImpact', (p) => {
      if (p && p.victimId != null) {
        this._recordBodyImpactCompression(p.victimId, p.rating, p.normal || p.approach, p.pos);
      }
      this._applyMasslineFeelPunch({
        type: 'tether.whip_impact',
        rating: p && p.rating,
        severity: p && p.severity,
      }, p);
    });
  },

  _recordBodyImpactCompression(entityId, rating, normal, pos = null) {
    if (!this._bodyImpactCompression || entityId == null) return false;
    const state = this.state;
    if (!state || state.mode !== 'flight' || !this._modalClear()) return false;
    if (photoModeFeelPresentation(state).silencePunch) return false;
    const mr = !!(state.settings && (state.settings.video?.motionReduce
      || state.settings.accessibility?.motionPreference === 'reduce'));
    return this._bodyImpactCompression.record(entityId, rating, normal, state, mr, pos);
  },

  _onPhysicsImpact(p) {
    if (!p) return;
    const state = this.state;
    if (!state) return;
    const ents = state.entities;
    if (!ents || typeof ents.get !== 'function') return;

    const a = ents.get(p.aId);
    const b = ents.get(p.bId);
    const playerId = state.playerId;
    const dp = Number.isFinite(p.dp) ? p.dp : 0;

    // CX-018 Gap 1: the player's hull also compresses on impact when struck by a body of
    // twice its mass or more (drawn-only; zero camera offset).
    if (playerId != null && (p.aId === playerId || p.bId === playerId)) {
      const player = p.aId === playerId ? a : b;
      const other = p.aId === playerId ? b : a;
      if (player && other) {
        const closing = Number.isFinite(p.preSolveClosingSpeed) && p.preSolveClosingSpeed > 0
          ? p.preSolveClosingSpeed
          : (Number.isFinite(p.playerDeltaV) && p.playerDeltaV > 0
            ? p.playerDeltaV
            : (player.mass > 0 ? dp / player.mass : 0));
        const tier = resolvePlayerHeavyStrikeTier(player.mass, other.mass, closing);
        if (tier) {
          let normal = p.normal;
          if (!normal && player.pos && other.pos) {
            normal = { x: player.pos.x - other.pos.x, z: player.pos.z - other.pos.z };
          }
          this._recordBodyImpactCompression(playerId, tier, normal, p.pos || player.pos);
        }
      }
    }

    const bodyDeltaV = (ent) => {
      if (!ent) return null;
      if (ent.type === 'station' || ent.type === 'asteroid') return null;
      const mass = ent.mass;
      if (!Number.isFinite(mass) || mass <= 0) return null;
      if (
        p.playerInvolved
        && ent.id === playerId
        && Number.isFinite(p.playerDeltaV)
        && p.playerDeltaV > 0
      ) {
        return p.playerDeltaV;
      }
      return dp / mass;
    };

    const dvA = bodyDeltaV(a);
    const dvB = bodyDeltaV(b);
    if (dvA == null && dvB == null) return;
    let deltaV = 0;
    if (dvA != null) deltaV = dvA;
    if (dvB != null && dvB > deltaV) deltaV = dvB;

    // Kick direction (PQ-159.00): the body that took the larger share of the exchange is the one
    // that got knocked. When the player is part of the contact it is always that body — the
    // player's camera kicks the way the player's hull went.
    const knockId = p.playerInvolved
      ? playerId
      : (dvB != null && (dvA == null || dvB > dvA) ? p.bId : p.aId);
    const otherId = knockId === p.bId ? p.aId : p.bId;
    this._queueCollisionFeel(p, deltaV, p.playerInvolved, p.aId, p.bId, p.dp, knockId, otherId,
      p.preSolveClosingSpeed);
  },

  _onCollisionConsequence(p) {
    if (!p || !Number.isFinite(p.exchangedMomentum) || p.exchangedMomentum <= 0) return;
    const playerId = this.state && this.state.playerId;
    const playerInvolved = playerId != null && (
      p.targetId === playerId || p.otherId === playerId || p.provenance?.actorId === playerId
    );
    // The target may already be retired by collision damage. The receipt's deltaV was measured
    // from exchangedMomentum and its mass at contact; never re-derive it from a later live body.
    // The receipt's subject (targetId) is the body the exchange knocked. When the player is a
    // contact party the player's own hull got shoved, so it owns the kick; when the player only
    // CAUSED the exchange (provenance.actorId), the kick follows the victim — the direction the
    // momentum actually went.
    const playerIsContact = playerId != null && (p.targetId === playerId || p.otherId === playerId);
    const knockId = playerIsContact ? playerId : p.targetId;
    const otherId = knockId === p.targetId ? p.otherId : p.targetId;
    this._queueCollisionFeel(p, p.deltaV, playerInvolved, p.targetId, p.otherId,
      p.exchangedMomentum, knockId, otherId, p.feelDeltaV, true);
  },

  // F9 — the rope's joke is three bodies agreeing: a player-caused release whose contact chain
  // reaches a THIRD distinct body earns exactly one extra beat. The causal root id keys the chain;
  // a two-body contact, an NPC-only chain, or a contact past the window earns nothing.
  _chainBeatFor(p, playerId) {
    if (playerId == null || !Number.isFinite(p.tick)) return false;
    const provenance = p.provenance || {};
    const evidenceRoot = p.stuntEvidence && p.stuntEvidence.root;
    const playerCaused = provenance.actorId === playerId
      || (evidenceRoot && evidenceRoot.actorId === playerId);
    if (!playerCaused) return false;
    const rootId = provenance.rootId ?? (evidenceRoot && evidenceRoot.id);
    if (rootId == null) return false;
    const rootTick = Number.isFinite(provenance.tick) ? provenance.tick
      : (evidenceRoot && Number.isFinite(evidenceRoot.tick) ? evidenceRoot.tick : null);
    if (!Number.isFinite(rootTick) || p.tick - rootTick > CHAIN_BEAT_WINDOW_TICKS) return false;
    let chain = this._chainBeats.get(rootId);
    if (!chain) {
      chain = { bodies: new Set(), fired: false, lastTick: p.tick };
      this._chainBeats.set(rootId, chain);
    }
    chain.lastTick = p.tick;
    if (p.targetId != null) chain.bodies.add(p.targetId);
    if (p.otherId != null) chain.bodies.add(p.otherId);
    if (this._chainBeats.size > 16) {
      for (const [id, entry] of this._chainBeats) {
        if (p.tick - entry.lastTick > CHAIN_BEAT_WINDOW_TICKS) this._chainBeats.delete(id);
      }
    }
    if (chain.fired || chain.bodies.size < 3) return false;
    chain.fired = true;
    return true;
  },

  _queueCollisionFeel(p, deltaV, playerInvolved, aId, bId, momentum, knockId, otherId, feelDeltaV = null, allowChainBeat = false) {
    const state = this.state;
    if (!state || state.mode !== 'flight' || !this._modalClear()) return;
    const mr = !!(state.settings && state.settings.video && state.settings.video.motionReduce);
    if (mr) return;
    const playerId = state.playerId;
    const contactPlayer = playerId != null && (aId === playerId || bId === playerId);
    const provenanceActor = p && p.provenance ? p.provenance.actorId : null;
    const playerCausedRemote = !contactPlayer && playerId != null
      && (provenanceActor === playerId || (p && p.causalActorId === playerId));
    const context = this._collisionFeelContext;
    context.playerContact = !playerCausedRemote;
    if (!playerCausedRemote) {
      // R10: a room contact never punches the FOV; counted so the camera trace shows it.
      const gate = this._cameraGate();
      if (gate) gate.refuse('collisionFov', state.simTime, 'fov');
      return;
    }
    const chainBeat = allowChainBeat === true && this._chainBeatFor(p, playerId);
    const tick = Number.isFinite(p.tick) ? p.tick : state.tick;
    if (Number.isFinite(tick) && tick === this._armedCollisionTick && aId != null && bId != null
      && ((aId === this._armedCollisionAId && bId === this._armedCollisionBId)
        || (aId === this._armedCollisionBId && bId === this._armedCollisionAId))) return;

    const presentedDeltaV = Number.isFinite(feelDeltaV) && feelDeltaV > 0 ? feelDeltaV : deltaV;
    const pending = this._pendingCollisionFeel;
    if (pending && !(presentedDeltaV > pending.deltaV)) return;
    const ents = state.entities;
    let playerDistance = 0;
    if (!playerInvolved) {
      const player = state.playerId != null && ents && typeof ents.get === 'function'
        ? ents.get(state.playerId) : null;
      if (player && player.pos && p.pos) {
        playerDistance = Math.hypot(
          (player.pos.x || 0) - (p.pos.x || 0),
          (player.pos.z || 0) - (p.pos.z || 0),
        );
      } else {
        playerDistance = 1e9;
      }
    }

    // Kick direction: from the counterpart body toward the knocked hull — the direction that hull
    // was physically shoved. Positions stay the authority (they survive retired or degenerate
    // bodies better than a field read); the signed-normal fallback below is now trustworthy on
    // BOTH backends — SFQ-B183 orients every physics:impact normal aId→bId at capture, so
    // "b/other end is pushed +n, a/target end −n" is a receipt fact, not a custom-backend guess.
    const bodyAt = (id) => (id != null && ents && typeof ents.get === 'function' ? ents.get(id) : null);
    const knockBody = bodyAt(knockId);
    const otherBody = bodyAt(otherId);
    const finitePos = (pos) => pos && Number.isFinite(pos.x) && Number.isFinite(pos.z);
    let kickDirX = 0;
    let kickDirZ = 0;
    const aim = (fx, fz, tx, tz) => {
      const d = Math.hypot(tx - fx, tz - fz);
      if (!(d > 1e-3)) return false;
      kickDirX = (tx - fx) / d;
      kickDirZ = (tz - fz) / d;
      return true;
    };
    if (finitePos(knockBody && knockBody.pos) && finitePos(otherBody && otherBody.pos)) {
      aim(otherBody.pos.x, otherBody.pos.z, knockBody.pos.x, knockBody.pos.z);
    } else if (finitePos(knockBody && knockBody.pos) && finitePos(p.pos)) {
      aim(p.pos.x, p.pos.z, knockBody.pos.x, knockBody.pos.z);
    }
    if (kickDirX === 0 && kickDirZ === 0 && p.normal
      && Number.isFinite(p.normal.x) && Number.isFinite(p.normal.z)) {
      const nl = Math.hypot(p.normal.x, p.normal.z);
      if (nl > 1e-6) {
        const sign = knockId === bId ? 1 : -1;
        kickDirX = (p.normal.x / nl) * sign;
        kickDirZ = (p.normal.z / nl) * sign;
      }
    }

    context.deltaV = deltaV;
    context.feelDeltaV = presentedDeltaV;
    context.playerDistance = playerDistance;
    context.motionReduce = mr;
    context.mode = state.mode;
    context.momentum = Number.isFinite(momentum) ? Math.max(0, momentum) : 0;
    // The kick reads the same pre-solve axis hitstop/trauma do: the receipt's dp is the
    // solver-capped share — a 150 WU/s ram and a 40 WU/s nudge carry the same number — so it
    // scales onto the presented speed before the momentum table maps it.
    if (deltaV > 0 && presentedDeltaV > deltaV && context.momentum > 0) {
      context.momentum *= Math.min(8, presentedDeltaV / deltaV);
    }
    context.kickDirX = kickDirX;
    context.kickDirZ = kickDirZ;
    // W-CAMERA (row 545): the directed kick answers only genuinely massive contact — T4 and up
    // on the Line throw-tier ladder, i.e. a hulk-class body or heavier. A boulder slam still
    // reads through trauma and hitstop; it just never slides the frame.
    context.kickTier = Math.max(
      lineThrowTierForBody(knockBody),
      lineThrowTierForBody(otherBody),
    );
    const result = resolveCollisionFeel(p, context, this._collisionFeelScratch);
    if (!result) return;
    result.tick = tick;
    result.aId = aId;
    result.bId = bId;
    result.chainBeat = chainBeat === true;
    this._pendingCollisionFeel = result;
  },

  _flushPendingCollision() {
    const pending = this._pendingCollisionFeel;
    if (!pending) return;
    this._pendingCollisionFeel = null;

    const cooling = this._collisionHitstopCooldown > 0;
    const armed = this._armedCollisionDeltaV || 0;
    // A chain's third-body contact always arms — it is a discrete event, not a grind repeat.
    if (cooling && !pending.chainBeat && !(pending.deltaV > armed * COLLISION_UPGRADE_RATIO)) return;

    if (this.state.mode !== 'flight' || !this._modalClear()) return;
    const mr = this.state.settings && this.state.settings.video && this.state.settings.video.motionReduce;
    if (mr) return;

    // OVH-06a / R10: a collision is a room event. The body that was hit answers it (flash,
    // sparks, dent, tumble, sound); the camera trauma, the kick and the frame hold do not. The FOV
    // punch and the pacing below stay so a rope chain's third-body beat keeps its single-shot
    // gate, and the refusal is counted per cause for the camera trace.
    // The FOV punch is camera motion too. _queueCollisionFeel only ever queues a contact the
    // player caused (their own throw / rope chain, provenance-stamped); every other contact -
    // NPC against NPC, a bump the player merely witnessed - is refused there and counted as
    // 'collisionFov', so a pending record here is always the player's own beat.
    const gate = this._cameraGate();
    this._trigger(pending.hsDur, pending.fov, 0, null, 'collisionFov');
    if (gate) gate.refuse('collision', this.state.simTime, 'trauma');
    this._collisionHitstopCooldown = COLLISION_HITSTOP_COOLDOWN;
    this._armedCollisionDeltaV = pending.deltaV;
    this._armedCollisionTick = pending.tick;
    this._armedCollisionAId = pending.aId;
    this._armedCollisionBId = pending.bId;
    if (pending.chainBeat) this._chainBeatQueued = CHAIN_BEAT_DIP_S;
  },

  _onMoment(p) {
    if (!p) return;
    if (this.state.mode !== 'flight' || !this._modalClear()) return;
    const mr = this.state.settings && this.state.settings.video && this.state.settings.video.motionReduce;
    if (p.presentationOwner === 'stuntGrammar') {
      // CX-019 hard law: zero punch zoom on hits/stunts.
      return;
    }
    const beat = resolveMomentBeat(MOMENT_DETECTOR_EVENT, p, {
      motionReduce: !!mr,
      mode: this.state.mode,
    });
    if (!beat) return;
    this._trigger(beat.dipS, beat.fov, 0, null, 'momentFov');
    applyMomentBeat(this, beat);
  },

  _applyMasslineFeelPunch(event, raw) {
    if (this.state.mode !== 'flight' || !this._modalClear()) return;
    const mr = this.state.settings && this.state.settings.video && this.state.settings.video.motionReduce;
    const punch = resolveMasslineFeelPunch(event, {
      motionReduce: !!mr,
      mode: this.state.mode,
    });
    if (!punch) return;
    if (punch.hsDur > 0 || punch.fov > 0 || punch.vig > 0) {
      this._trigger(punch.hsDur || 0, punch.fov || 0, punch.vig || 0, punch.vig > 0 ? 'hit' : null, 'masslineFov');
    }
    if (punch.trauma > 0) {
      const ctrl = this.state.render && this.state.render.cameraCtrl;
      if (ctrl && typeof ctrl.addTrauma === 'function') {
        let trauma = punch.trauma;
        // Distance falloff for whip impacts with world pos.
        if (raw && raw.pos && event && String(event.type || '').includes('whip')) {
          const player = this.state.entities && this.state.entities.get(this.state.playerId);
          if (player && player.pos) {
            const d2 = (player.pos.x - raw.pos.x) ** 2 + (player.pos.z - raw.pos.z) ** 2;
            trauma = d2 <= 400 * 400 ? trauma : Math.min(trauma, trauma * ((400 * 400) / d2));
          }
        }
        const cid = String(punch.id || '');
        ctrl.addTrauma(trauma, cid === 'release.razor' ? 'perfectRelease' : (/tumble/.test(cid) ? 'tumble' : 'whip'));
      }
    }
    // OVH-06a: a perfect (razor) release is a hero beat and earns the only hitstop there is.
    if (punch.id === 'release.razor') this._holdCameraBeat(punch.hsDur, 'perfectRelease');
  },

  _applyKineticCrunch(crunch, scales = null) {
    if (!crunch) return;
    if (this.state.mode !== 'flight' || !this._modalClear()) return;
    const mr = this.state.settings && this.state.settings.video && this.state.settings.video.motionReduce;
    if (mr) return;
    if (photoModeFeelPresentation(this.state).silencePunch) return;
    const fovScale = scales && Number.isFinite(scales.fovScale) ? scales.fovScale : 1;
    const traumaScale = scales && Number.isFinite(scales.traumaScale) ? scales.traumaScale : 1;
    // Heavy contacts bite with a 1–2 frame hit-stop; _trigger keeps the longer of any dip already
    // running and stacks the FOV punch. Rhythmic ticks (hsDur = 0) only punch the FOV.
    this._trigger(crunch.hsDur || 0, Math.max(0, crunch.fov * fovScale), 0, null, 'crunchFov');
    // OVH-06a / R10: a crunch is felt on the body, not at the camera - no trauma, no hold. The
    // refusal is counted so the camera trace shows what the room asked for.
    const gate = this._cameraGate();
    if (gate) gate.refuse('crunch', this.state.simTime, 'trauma');
    void traumaScale;
  },

  /**
   * CX-019 hard law: zero impact offsets on hits. Weapon hits read on the struck body, never by
   * kicking or holding the camera.
   */
  _applyWeaponKick(kick) {
    if (!kick || !(kick.kickWu > 0)) return false;
    const gate = this._cameraGate();
    if (gate) gate.refuse('weaponKick', this.state && this.state.simTime, 'kick');
    return false;
  },

  /** The OVH-06a camera gate; created on first use so every camera motion shares one ledger. */
  _cameraGate() {
    const r = this.state && this.state.render;
    if (!r) return null;
    return r.cameraGate || (r.cameraGate = createCameraGate());
  },

  /**
   * OVH-06a / R10 - the one damage the camera answers: a hard blow (>= 8 % of max hull in one hit)
   * to the player's own hull. A small kick toward the side the blow came from and a red edge pulse
   * on that side; every smaller blow is felt on the hull alone (counted, refused).
   */
  _onPlayerBlow(p) {
    const state = this.state;
    if (!state || state.mode !== 'flight' || !this._modalClear()) return;
    const playerId = state.playerId;
    if (playerId == null || !(p.isPlayer || p.targetId === playerId)) return;
    const ents = state.entities;
    const player = ents && typeof ents.get === 'function' ? ents.get(playerId) : null;
    const frac = playerBlowFraction(p, player && player.hullMax);
    const gate = this._cameraGate();
    if (!(frac >= HULL_BLOW_MIN_FRACTION)) {
      if (frac > 0 && gate) gate.refuse('hullChip', state.simTime, 'trauma');
      return;
    }
    // Which side: from the player toward whatever dealt the blow (attacker, else the hit point,
    // else the shot's own approach reversed).
    let dx = 0;
    let dz = 0;
    const px = player && player.pos ? player.pos.x : 0;
    const pz = player && player.pos ? player.pos.z : 0;
    const attacker = p.attackerId != null && ents && typeof ents.get === 'function' ? ents.get(p.attackerId) : null;
    if (attacker && attacker.pos && Number.isFinite(attacker.pos.x)) {
      dx = attacker.pos.x - px;
      dz = attacker.pos.z - pz;
    } else if (p.pos && Number.isFinite(p.pos.x) && Math.hypot(p.pos.x - px, p.pos.z - pz) > 1e-3) {
      dx = p.pos.x - px;
      dz = p.pos.z - pz;
    } else if (p.approach && Number.isFinite(p.approach.x)) {
      dx = -p.approach.x;
      dz = -p.approach.z;
    }
    const fx = resolveHullBlowFeel(frac, dx, dz, resolveVfxAccessibilityProfile(state.settings).id);
    if (!fx) return;
    // CX-019 hard law: zero impact offsets on hits. The directional red edge pulse stays so the
    // player feels the blow's bearing without moving the camera.
    this._edgePulse(fx);
    if (gate) gate.admit('hullHit', frac, state.simTime, 'edge');
  },

  _edgePulse(fx) {
    if (photoModeFeelPresentation(this.state).hideVignette) return;
    const el = this._ensureEdge();
    if (!el) return;
    const x = Math.max(-10, Math.min(110, fx.edgeX));
    const y = Math.max(-10, Math.min(110, fx.edgeY));
    el.style.background = 'radial-gradient(ellipse 65% 65% at ' + x.toFixed(1) + '% ' + y.toFixed(1)
      + '%, rgba(255,50,40,1) 0%, rgba(255,50,40,0) 70%)';
    el.style.display = 'block';
    this._edgeLevel = Math.max(this._edgeLevel || 0, fx.peak);
    this._edgeStatic = fx.static === true;
    this._edgeHoldS = fx.static ? EDGE_STATIC_HOLD_S : 0;
    el.style.opacity = String(this._edgeLevel);
  },

  _ensureEdge() {
    if (this._edgeEl && this._edgeEl.isConnected) return this._edgeEl;
    if (typeof document === 'undefined') return null;
    const root = document.getElementById('hud') || document.body;
    if (!root) return null;
    const el = document.createElement('div');
    el.id = 'sf-feel-edge';
    el.style.display = 'none';
    root.appendChild(el);
    this._edgeEl = el;
    return el;
  },

  _stepEdge(frameDt) {
    if (!(this._edgeLevel > 0.001)) return;
    const el = this._edgeEl;
    const dt = Number.isFinite(frameDt) ? Math.max(0, frameDt) : 0;
    if (this._edgeStatic) {
      // Reduced motion / flashing: a steady tint, no pulse - held, then gone.
      this._edgeHoldS = Math.max(0, (this._edgeHoldS || 0) - dt);
      if (this._edgeHoldS <= 0) this._edgeLevel = 0;
    } else {
      this._edgeLevel *= Math.exp(-EDGE_PULSE_DECAY_PER_S * dt);
    }
    if (this._edgeLevel < 0.01) this._edgeLevel = 0;
    if (!el) return;
    if (this._edgeLevel <= 0) { el.style.opacity = '0'; el.style.display = 'none'; }
    else el.style.opacity = String(this._edgeLevel);
  },

  /** Freeze the presentation camera for the contact beat; never the simulation clock. */
  _holdCameraBeat(seconds, cause) {
    if (!(Number.isFinite(seconds) && seconds > 0)) return false;
    const ctrl = this.state && this.state.render && this.state.render.cameraCtrl;
    if (!ctrl || typeof ctrl.hold !== 'function') return false;
    return ctrl.hold(Math.min(HS_CAMERA_HOLD_MAX, seconds), cause) !== false;
  },

  /** HARMONY-FIX 5 (R23): every field-of-view change asks the camera gate; only the player's own
   *  acts (boost, jump) are admitted, one beat per 250 ms. Hits, kills, collisions, moments are not. */
  _postFov(deg, cause) {
    if (!(Math.abs(Number(deg)) > 0)) return 0;
    // The renderer owns the shared gate; a bare rig without one gets a private gate so the same
    // rule applies without conjuring the shared ledger (which changes how the camera admits kills).
    const shared = this.state && this.state.render && this.state.render.cameraGate;
    const gate = shared || this._fovGate || (this._fovGate = createCameraGate());
    const out = gate.motion('fov', cause, deg, this.state.simTime);
    if (out !== 0) this._fovPunch = addFovPunch(this._fovPunch, out);
    return out;
  },

  // Arm a punch. `vigCls` selects which vignette gradient ('hit'|'death'|null).
  _trigger(beatDuration, fovAdd, vigPeak, vigCls, fovCause = 'presentation') {
    // Keep camera feedback out of modal screens and non-flight routes.
    if (this.state.mode !== 'flight') return;
    if (!this._modalClear()) return;
    const mr = this.state.settings && this.state.settings.video && this.state.settings.video.motionReduce;
    // Motion-reduce keeps the information (it's still a big hit) but drops the vestibular effects:
    // the chained camera accent and the FOV punch go; the edge wash is light, not motion, and
    // stays under the profile below (a11y-hit-vignette).
    if (!mr) {
      // Sequence the chain's second camera accent after this visual beat. A delayed
      // render can delay that accent, but has no effect on simulation progress.
      this._beatTimer = Math.max(this._beatTimer || 0, beatDuration || 0);
      // FOV punch: stack onto the envelope (peak preserved; applied FOV rises in frame()).
      this._postFov(fovAdd, fovCause);
    }

    // Vignette: swap gradient class and raise opacity toward the peak. The full profile snaps to
    // the authored peak; a stretched profile swells to its softened peak and holds it instead.
    const vigEl = this._ensureVignette();
    if (vigEl && vigPeak > 0) {
      vigEl.className = 'sf-feel-vig' + (vigCls ? (' sf-feel-vig--' + vigCls) : '');
      vigEl.style.display = 'block';
      const profile = resolveDamageVignetteProfile(this.state.settings);
      const peak = damageVignettePeak(vigPeak, profile);
      if (profile.riseRate === Infinity && !(profile.holdS > 0)) {
        this._vig = Math.max(this._vig, peak);
      } else {
        this._vigTarget = Math.max(this._vigTarget || 0, peak);
        this._vigHoldS = Math.max(this._vigHoldS || 0, profile.holdS);
      }
    }
  },

  // Kill-cam "kiss": camera push-zoom only, with no simulation slowdown.
  // FB-084: the beat is weight-keyed, so an explicit trigger without a victim mass resolves
  // through the unknown-mass law (the conservative medium beat) on the camera controller itself.
  _triggerKillCam() {
    if (this.state.mode !== 'flight') return;
    if (!this._modalClear()) return;
    const ctrl = this.state.render && this.state.render.cameraCtrl;
    if (ctrl && typeof ctrl.killCam === 'function') ctrl.killCam(0);
  },

  // True when no modal screen is open (screenManager maintains state.ui.screenStack).
  // We treat "any open screen" as "do not steal the freeze" — pause/save/mainMenu all open one.
  _modalClear() {
    const ui = this.state.ui || {};
    const stack = ui.screenStack || ui.screens;
    return !ui.docked && (!stack || stack.length === 0);
  },

  _updateCombatPaceCue(frameDt, photoFeel) {
    const state = this.state;
    const render = state.render;
    const settings = state.settings;
    if (!render) return;
    const inactive = state.mode !== 'flight' || !this._modalClear() || photoFeel.active
      || render.sectorShellAdmission || !(state.timeScale > 0);
    const targetIntensity = inactive ? 0 : combatPaceSourceIntensity(state);
    if (targetIntensity === 0 && !render.combatPaceVignette && !render.combatPaceEffect) return;

    const reducedMotion = settings?.video?.motionReduce || settings?.accessibility?.motionPreference === 'reduce';
    const softCue = reducedMotion || resolveVfxAccessibilityProfile(settings).id !== 'full';
    // The time source already ramps smoothly; this light smoothing only keeps presentation
    // continuous across lifecycle clears. There is deliberately no trauma, flash, colour wash,
    // or written label - the cue is a faint edge shadow plus longer motion streaks.
    const effect = damp(render.combatPaceEffect || 0, targetIntensity, 8, Math.max(0, frameDt));
    render.combatPaceEffect = effect < 0.001 ? 0 : effect;
    render.combatPaceVignette = render.combatPaceEffect
      * (softCue ? COMBAT_PACE_PRESENTATION.vignetteSoft : COMBAT_PACE_PRESENTATION.vignette);
  },

  _resetHitStop() {
    this._beatTimer = 0;
    this._pendingSwarmBossBeat = null;
    this.timeEffects.clear('feel:hit-stop');
    this._collisionHitstopCooldown = 0;
    this._armedCollisionDeltaV = 0;
    this._pendingCollisionFeel = null;
    this._armedCollisionTick = null;
    this._armedCollisionAId = null;
    this._armedCollisionBId = null;
    this._chainBeats.clear();
    this._chainBeatQueued = 0;
  },

  // The render submission owner reads this lease before any stage/prewarm/world draw.
  // A death sheet may retain it; Photo, navigation, docks and route changes may not.
  isDeathBellFrameHeld(state = this.state) {
    const stack = state && state.ui && state.ui.screenStack;
    const deathSheet = Array.isArray(stack) && stack.length === 1 && stack[0] === 'gameOver';
    const video = state && state.settings && state.settings.video;
    if (state !== this.state || !state || (state.mode !== 'flight' && !(state.mode === 'paused' && deathSheet))
        || state.ui?.docked || (Array.isArray(stack) && stack.length > 0 && !deathSheet)
        || state.render?.photoMode?.active || state.render?.sectorShellAdmission
        || video?.motionReduce || video?.flashReduce
        || state.settings?.accessibility?.flashReduce) this._deathBellFrameHoldS = 0;
    return this._deathBellFrameHoldS > 0;
  },

  // `frameDt` is the presented world-frame delta: beats, punches and speed effects tied to world
  // events slow with bullet time and hold with the world. `wallDt` is the unscaled present step:
  // the screen-space damage vignette and hard-blow edge pulse fade on it, so a hit taken just
  // before bullet time or the level-up pick does not paint the screen red for seconds.
  frame(frameDt, state, wallDt = frameDt) {
    // We keep using the ctx-cached state reference; the registry passes the live state too.
    void state;
    const overlayDt = Number.isFinite(wallDt) ? Math.max(0, wallDt) : 0;

    // R10: let the impact frame draw first, then hold the chase briefly while simulation runs.
    this._swarmHeroHoldCooldownS = Math.max(0, this._swarmHeroHoldCooldownS - frameDt);
    if (this._pendingSwarmBossBeat !== null) {
      const wave = this._pendingSwarmBossBeat;
      this._pendingSwarmBossBeat = null;
      const st = this.state;
      if (st.run?.wave === wave && st.mode === 'flight' && this._modalClear()
        && !st.render?.sectorShellAdmission && !photoModeFeelPresentation(st).silencePunch
        && arcadeEffectsLevel(st.settings) === 'full' && this._holdCameraBeat(HS_CAMERA_HOLD_MAX, 'bossBreak')) {
        this._swarmHeroHoldCooldownS = SWARM_HERO_HOLD_REARM_S;
      }
    }

    if (this.isDeathBellFrameHeld(this.state)) {
      this._deathBellFrameHoldS = Math.max(0, this._deathBellFrameHoldS
        - (Number.isFinite(frameDt) ? Math.max(0, frameDt) : 0));
    }

    // ---- rate-limit collision camera feedback on presentation time ----
    this._beatTimer = Math.max(0, this._beatTimer - frameDt);
    if (this._collisionHitstopCooldown > 0) {
      this._collisionHitstopCooldown = Math.max(0, this._collisionHitstopCooldown - frameDt);
    }
    this._flushPendingCollision();

    // F9 — the chain's extra camera beat is presentation-only.
    if (this._chainBeatQueued > 0 && this._beatTimer <= 0) {
      const dipS = this._chainBeatQueued;
      this._chainBeatQueued = 0;
      this._trigger(dipS, CHAIN_BEAT_FOV, 0, null, 'collisionFov');
    }

    const photoFeel = photoModeFeelPresentation(this.state);
    this._updateCombatPaceCue(frameDt, photoFeel);
    if (this._bodyImpactCompression) {
      if (this.state && this.state.render) {
        this.state.render.bodyImpactCompression = this._bodyImpactCompression;
      }
      if (photoFeel.silencePunch) {
        this._bodyImpactCompression.clear();
      } else {
        const mr = !!(this.state && this.state.settings && (this.state.settings.video?.motionReduce
          || this.state.settings.accessibility?.motionPreference === 'reduce'));
        this._bodyImpactCompression.step(frameDt, mr);
      }
    }
    if (photoFeel.silencePunch) {
      this._fovPunch = 0;
      this._fovPunchApplied = 0;
    }
    if (photoFeel.hideVignette) {
      this._vig = 0;
      this._vigTarget = 0;
      this._vigHoldS = 0;
      if (this._vigEl) {
        this._vigEl.style.opacity = '0';
        this._vigEl.style.display = 'none';
      }
    }

    // ---- FOV punch integration ----
    // Envelope holds the authored impulse energy; applied is what the camera carries. Rise is
    // rate-limited (U13 dense-scene legibility) so recoil+hit stacking cannot thrash the projection
    // matrix; decay only runs after applied has caught the envelope peak so spectacle still lands
    // in full. Shared pure step with the headless dense-scene probe.
    if (Math.abs(this._fovPunch) > 0.001 || Math.abs(this._fovPunchApplied) > 0.001) {
      const stepped = stepFovPunch(this._fovPunch, this._fovPunchApplied, frameDt);
      this._fovPunch = stepped.envelope;
      this._fovPunchApplied = stepped.applied;
    }
    const cam = this.state.render && this.state.render.camera;
    if (cam && cam.isPerspectiveCamera) {
      // Derive the base from settings every frame (NOT a one-time cache) so the FOV slider and the
      // punch cooperate: the slider sets settings.video.fov (renderer live-applies it), and we add
      // the transient punch on top. When no punch is active we simply mirror the setting, so the
      // slider is always authoritative and never fights the punch.
      const baseFov = (this.state.settings && this.state.settings.video && this.state.settings.video.fov) || 50;
      const target = baseFov + this._fovPunchApplied;
      if (Math.abs(cam.fov - target) > 0.001) {
        cam.fov = target;
        cam.updateProjectionMatrix();
      }
    }

    // ---- vignette integration ----
    // a11y-hit-vignette: the pure stepper owns rise / hold / decay; with the full profile and no
    // pending swell it is exactly the authored exponential fade.
    const vigPending = (this._vigTarget || 0) > 0.001;
    const vigEl = this._vig > 0.001 || vigPending ? this._ensureVignette() : this._vigEl;
    if ((this._vig > 0.001 || vigPending) && vigEl) {
      const v = this._vigStep || (this._vigStep = { level: 0, target: 0, hold: 0 });
      v.level = this._vig;
      v.target = this._vigTarget || 0;
      v.hold = this._vigHoldS || 0;
      stepDamageVignette(v, resolveDamageVignetteProfile(this.state.settings), overlayDt);
      this._vig = v.level;
      this._vigTarget = v.target;
      this._vigHoldS = v.hold;
      if (this._vig < 0.001 && !(this._vigTarget > 0)) { this._vig = 0; vigEl.style.opacity = '0'; vigEl.style.display = 'none'; }
      else vigEl.style.opacity = String(this._vig);
    }

    // ---- hard-blow edge pulse (OVH-06a) ----
    if (photoFeel.hideVignette) this._edgeLevel = 0;
    this._stepEdge(overlayDt);

    // ---- low-hull heartbeat ----
    // The 'HULL CRITICAL' alert banner says it once; this edge keeps saying it without stealing
    // attention. Class toggles only on state change; --crit deepens the beat as hull approaches
    // zero, written at a coarser epsilon so it doesn't churn style recalcs every frame.
    const critPlayer = state.entities && state.entities.get(state.playerId);
    const critFrac = critPlayer && critPlayer.hullMax > 0 ? Math.max(0, critPlayer.hull / critPlayer.hullMax) : 1;
    const crit = critFrac > 0 && critFrac < 0.25;
    if (crit !== this._hullCritOn) {
      this._hullCritOn = crit;
      const el = crit ? this._ensureHullCrit() : this._hullCritEl;
      if (el) el.classList.toggle('on', crit);
    }
    if (crit && this._hullCritEl) {
      const depth = 1 + ((0.25 - critFrac) / 0.25) * 0.7;   // 1.0 at 25% hull → ~1.7 near zero
      if (Math.abs(depth - this._hullCritDepth) > 0.02) {
        this._hullCritDepth = depth;
        this._hullCritEl.style.setProperty('--crit', depth.toFixed(2));
      }
    }

    // ---- redline shake, then speed-lines overlay ----
    this._updateRedlineShake(frameDt);
    this._updateSpeedLines(frameDt);
  },
};
