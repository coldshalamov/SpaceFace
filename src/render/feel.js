// Presentation feedback: the damage vignette, the hard-blow edge pulse, boost/jump FOV punches,
// and the speed-line overlay drive. (Hero time beats live in timeBeats.js; this file never
// holds the camera or bends time.)
// Automatic feedback never owns simulation time. Contact/fragment storms must not
// slow flight, and simulation progress must not depend on this render timer draining.
//
// DESIGN (cooperates with the rest of the engine, never fights it):
//   - Explicit pause and player Focus remain owned by their gameplay/lifecycle systems.
//   - The FOV punch is a transient additive offset on the chase camera's fov, eased back. We reach
//     the camera via state.render.camera (a PerspectiveCamera) and restore its projection matrix.
//     Only the player's own acts (boost, jump) punch it (R10 / I32); hits, kills, collisions and
//     moments never do — this file no longer computes a refused camera request and throws it away.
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
import { getLoadSession } from '../core/loadSession.js';
import { resolveGovernedCombatSpeed } from '../core/flight/propulsionCatalog.js';
import { isSwarmRuleset } from '../systems/survivalSwarm.js';
import { createCameraGate, HULL_BLOW_MIN_FRACTION, playerBlowFraction } from './shakeAdmission.js';
import { CAMERA_FRAMING_CONFIG } from '../data/cameraFraming.js';
import {
  VL_WAKE_AT,
  VL_COLOR,
  VL_COMPOSITE,
  publishVelocityLanguage,
  resolveRegionCrossfade,
  velocityBandDrive,
} from './velocityLanguage.js';
import { resolveMasslineFeelPunch } from './masslinePresentation.js';
import { motionReducedFromSettings, resolveVfxAccessibilityProfile } from './vfxAccessibility.js';
import { beatEffectsAllowed } from './timeBeats.js';
import { shouldRedrawAfterLatePresent } from './admissionSliceBudget.js';
import { fillSpeedLineStreak, speedLineStreakGradient } from './speedLineStrokeCache.js';
import {
  createBodyImpactCompressionBook,
  resolveContactSquashTier,
  resolvePlayerHeavyStrikeTier,
} from './bodyImpactCompression.js';
import { gunFamilyOf } from '../data/gunFamilies.js';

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

// OVH-06a / R10 - a hard blow to the player's own hull (>= 8 % of max hull in one hit) is the only
// damage the camera answers: a small kick toward the side the blow came from, and a red edge pulse
// on that side of the screen. Pure: the caller supplies the direction and the accessibility id.
export const EDGE_PULSE_PEAK = 0.55;
export const EDGE_PULSE_DECAY_PER_S = 3.2;
export const EDGE_STATIC_TINT = 0.28;
export const EDGE_STATIC_HOLD_S = 0.9;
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
    // top-down camera, no yaw follow: world +x is screen right, world +z is screen down
    edgeX: 50 + 55 * nx,
    edgeY: 50 + 55 * nz,
    peak: reduced ? EDGE_STATIC_TINT : Math.min(0.85, EDGE_PULSE_PEAK + fraction),
    static: reduced,
  });
}

// Collision contact-size curve. Physics impacts and combat consequence receipts share one
// curve; this maps deltaV onto a monotone magnitude ramp so a scrape reads small and a slam
// reads large — a contact-size number for sparks, flash, light and the physics event, NOT
// camera trauma. The camera never answers a contact (R10); the curve only sizes body-side
// presentation.
export const COLLISION_DELTA_V_FLOOR = 8;     // WU/s — bar B9's own floor; below this is touching
export const COLLISION_DELTA_V_REF = 150;     // WU/s — reference slam; curve reaches its ceiling here
// Contact-size ceiling. Named for what it drives now: sparks, flash, light and the physics
// event's payload.trauma magnitude — no camera ever reads it.
const CONTACT_MAGNITUDE_MAX = 0.35;
const IMPACT_KNOCK_DV = 40;                   // WU/s — scrape → knock
const IMPACT_SLAM_DV = 100;                   // WU/s — knock → slam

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

/**
 * Contact-size curve for a physics contact (PQ-139.00, reduced). Returns the magnitude that
 * sizes sparks, flash, light and the physics event's `payload.trauma` — the name `trauma` is
 * historical: no camera reads it, it is a contact-size number (0..CONTACT_MAGNITUDE_MAX).
 * `id` names the contact band (scrape / knock / slam) for audio and tests; `deltaV` is the
 * presented speed the curve answered to. Pure: no DOM, no state, no wall-clock, no RNG.
 */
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
  const trauma = CONTACT_MAGNITUDE_MAX * t;

  let id = 'impact.slam';
  if (deltaV < IMPACT_KNOCK_DV) id = 'impact.scrape';
  else if (deltaV < IMPACT_SLAM_DV) id = 'impact.knock';

  if (!out) return Object.freeze({ id, deltaV, trauma });
  out.id = id;
  out.deltaV = deltaV;
  out.trauma = trauma;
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

const STYLE_ID = 'sf-feel-style';

// Cue durations sequence camera accents only. Automatic presentation cues
// never request simulation time.
export const DEATH_BELL_FRAME_HOLD_S = 0.25;
// The one effect of a rated holy-shit moment that reached anything: the audio stinger.
const BEAT_STINGER = 'moment.stinger';
const FOV_DECAY = 6.5;         // exponential decay rate (higher = snappier return)
// U13 (WF-15 dense-scene legibility): the punch ENVELOPE still steps to full amplitude so combat
// energy is unchanged, but the applied camera FOV rises at a bounded rate so dense recoil+hit
// stacking cannot thrash the projection matrix at 100+ deg/s. Decay only runs once the applied
// FOV has caught the envelope peak — spectacle lands in full; only the discontinuous jump is gone.
export const FOV_PUNCH_RISE_RATE = 28; // deg/s — full 2.2° heavy punch peaks in ~80 ms
export const FOV_PUNCH_CAP = 8;        // deg — punch envelope ceiling (the old death punch + 1)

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
 * The vignette ladder for a hit ON the player (combat:damage receipts). Pure: shield break and
 * a heavy blow or kill carry the full wash; armor and hull hits a lighter one; everything else
 * none. (A heavy kinetic/explosive armor hit used to give 0.45 through the retired crunch
 * branch; every armor hit now carries the same 0.6.)
 */
function hitVignettePeak(p) {
  if (p.brokeShield) return VIG_HEAVY;
  if (p.armorHit || p.hullHit) return VIG_HEAVY * 0.6;
  if (p.amount >= 25 || p.killing) return VIG_HEAVY;
  return 0;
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

// --- Ship never ignores you (fh2-feel-verbs-flight-never-ignores) --------------------------------
// When the player's hull cannot fly freely it says so on the hull instead of staying silent: a
// blue spark pulse every STUN_SPARK_INTERVAL_S while a control-loss status is worn. The statuses
// are the ones STATUS_DEFS actually applies to the player hull and that restrict free flight —
// movement multipliers/slow (pinned, goo), thrust/control scaling (ionized, cryo lock), sensor
// and lock loss (scrambled), or hard drive+weapon shutdown (shipjack). Burning and overheated
// restrict nothing about flight and stay out. The sim already applies every one of these; this
// only reads the streamed combat:statusApplied/Expired facts, never sim state.
export const STUN_SPARK_INTERVAL_S = 0.2;   // s between blue spark pulses on a stunned hull
export const STUN_STATUS_IDS = Object.freeze([
  'status_tumbling',
  'status_pinned',
  'status_scrambled',
  'status_goo',
  'status_shipjack_shutdown',
  'status_ionized',
  'status_cryo_lock',
]);
const STUN_STATUS_SET = new Set(STUN_STATUS_IDS);

/** True when a combat status id is one that stops the hull flying freely. */
export function isStunStatusId(statusId) {
  return STUN_STATUS_SET.has(statusId);
}

/**
 * One stun-spark cadence step. `cadence` = { sinceS, active } is written in place: the onset
 * pulses at once (the cause shows the moment it lands), then every STUN_SPARK_INTERVAL_S of
 * presented world time while stunned. Losing the stun resets the clock so the next onset pulses.
 */
export function stepStunSparkCadence(cadence, stunned, dt) {
  const c = cadence || (cadence = {});
  if (!stunned) {
    c.sinceS = 0;
    c.active = false;
    return false;
  }
  if (!c.active) {
    c.active = true;
    c.sinceS = 0;
    return true;
  }
  c.sinceS = (Number.isFinite(c.sinceS) ? c.sinceS : 0)
    + (Number.isFinite(dt) && dt > 0 ? dt : 0);
  if (c.sinceS >= STUN_SPARK_INTERVAL_S) {
    c.sinceS -= STUN_SPARK_INTERVAL_S;
    return true;
  }
  return false;
}

// Gun hull weight (catalog og.gun-hull-recoil): the sim already applies each gun's real recoil
// to the shared velocity; this is only the hull-model nudge so the shot's weight reads on the
// ship. By gun family (src/data/gunFamilies.js): the cannon families kick the hull, a hose of
// fire does not. `src/render/shipMicroMotion.js` is the hull owner that applies it.
export const GUN_HULL_NUDGE_BY_FAMILY = Object.freeze({
  thump: 1.0,
  needle: 0.5,
  boom: 1.2,
});

/** Presentation hull nudge for a weapon id, by its gun family. 0 for hose/pew/burn/flame/trick/unknown. */
export function resolveGunHullNudge(weaponId) {
  const family = gunFamilyOf(weaponId);
  return family ? (GUN_HULL_NUDGE_BY_FAMILY[family] || 0) : 0;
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
// loop; this owns only the numbers that used to run away. One vocabulary: the owner-directed
// four-band luminous wake (see ./velocityLanguage.js) is the drive, everywhere.
export function speedLineDrive(
  speed,
  maxSpeed,
  boosting,
  motionReduce,
  physicsEarned = false,
  out = null,
) {
  return velocityBandDrive(speed, maxSpeed, boosting, motionReduce, physicsEarned, out);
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
    // live state
    this._deathBellFrameHoldS = 0; // framebuffer lease, drained only by presentation frameDt
    this._pendingSwarmBossLook = null;
    this._pendingSwarmBossSubject = null;
    this._pendingSwarmBossEntrance = null;
    this._unsubs = [];              // _subscribe listener offs — drained by destroy()
    this._velocityDriveScratch = {};
    this._regionCrossfadeScratch = {};
    this._fovPunch = 0;       // envelope: authored punch amplitude (deg), may stack
    this._fovPunchApplied = 0; // what the PerspectiveCamera actually carries (rise-rate limited)
    this._vig = 0;            // current vignette opacity (0..1)
    this._vigTarget = 0;      // pending swell peak under a stretched (reduced) vignette profile
    this._vigHoldS = 0;       // seconds the stretched wash stays at peak after the latest hit
    this._vigStep = { level: 0, target: 0, hold: 0 };
    this._hullCritEl = null;
    this._stunStatuses = new Set(); // control-loss status ids the player hull currently wears
    this._stunSpark = { sinceS: 0, active: false };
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
      if (this.state.render.bodyImpactCompression === this._bodyImpactCompression) {
        this.state.render.bodyImpactCompression = null;
      }
    }
    this._resetBeats();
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
    // The live drive keeps one retained record.
    const drive = speedLineDrive(
      speed,
      maxSpd,
      boosting,
      mr,
      physicsEarned,
      this._velocityDriveScratch || (this._velocityDriveScratch = {}),
    );

    // Region volumes (D7, second half). `player.pos` is GLOBAL (`global_v1`) — world.js spawns
    // entities through `_toGlobal`, and the render frame membrane converts to the rebased draw frame
    // only at draw time. Resolving the crossfade HERE, from the one position we know is global, is
    // what lets the background consume it without ever seeing a frame-local coordinate: the render
    // frame rebases every 8192 WU, and a region blend keyed on a rebasing frame would jump.
    let region = null;
    if (player && player.pos) {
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
    // of stacking duplicate listeners — each duplicate would re-run these handlers per
    // event (double FOV punch, double vignette) and could write a stale-bus event into the new
    // time-effects service.
    const bus = { on: (event, fn, opts) => {
      const off = this.bus.on(event, fn, opts);
      (this._unsubs ||= []).push(off);
      return off;
    } };

    const clearBeats = () => {
      this._resetBeats();
      this._deathBellFrameHoldS = 0;
      if (this._bodyImpactCompression) this._bodyImpactCompression.clear();
    };
    bus.on('sim:pause', () => {
      // A worn control-loss status survives the pause in the sim (frozen ticks mean no
      // expiry and no re-apply on resume), so keep tracking it and reset only the spark
      // cadence — otherwise the blue sparks never return after resume.
      this._resetBeats({ keepStunStatuses: true });
      // The ordinary after-action screen pauses immediately after this occurrence.
      // Retain its last flight picture for the bell; other pauses cancel the lease.
      const stack = state.ui && state.ui.screenStack;
      if (!Array.isArray(stack) || stack.length !== 1 || stack[0] !== 'gameOver') this._deathBellFrameHoldS = 0;
    });
    bus.on('game:new', clearBeats);
    bus.on('save:restoring', clearBeats);
    bus.on('save:loaded', clearBeats);
    bus.on('game:over:dismissed', () => { this._deathBellFrameHoldS = 0; });
    bus.on('mode:changed', () => { this.isDeathBellFrameHeld(state); });
    bus.on('run:started', () => {
      this._pendingSwarmBossLook = null;
      this._pendingSwarmBossSubject = null;
      this._pendingSwarmBossEntrance = null;
      if (this._bodyImpactCompression) this._bodyImpactCompression.clear();
    });
    bus.on('run:ended', () => {
      this._pendingSwarmBossLook = null;
      this._pendingSwarmBossSubject = null;
      this._pendingSwarmBossEntrance = null;
      if (this._bodyImpactCompression) this._bodyImpactCompression.clear();
    });
    bus.on('swarm:bossDown', (payload) => {
      const run = state.run;
      if (run?.kind !== 'survival' || !isSwarmRuleset(run.ruleset) || payload?.wave !== run.wave) return;
      this._pendingSwarmBossLook = run.wave;
      // bossDown fires only once every boss body is dead, and the body may be reaped before the
      // next presented frame: capture the (dead) subject now, while it is still in the graph.
      this._pendingSwarmBossSubject = this._bossBodyForWave(run.wave);
    });
    // Champion arrival (fh2-feel-frame camera-look-callers): bossIntro fires when the wave is
    // planned — before the hull lands — so arm the entrance here and let frame() resolve the
    // champion hull the moment it exists, then ask the queue for the bossEntrance look.
    bus.on('swarm:bossIntro', (payload) => {
      const run = state.run;
      if (run?.kind !== 'survival' || !isSwarmRuleset(run.ruleset)) return;
      const wave = Number.isInteger(payload?.wave) ? payload.wave : run.wave;
      if (wave !== run.wave) return;
      this._pendingSwarmBossEntrance = wave;
    });
    // A TK shatter kill (combat:shattered, emitted by the shatter owner with the kill
    // position) earns the hero-beat look at that position, through the queue only.
    bus.on('combat:shattered', (payload) => {
      if (!payload || !payload.pos || !Number.isFinite(payload.pos.x) || !Number.isFinite(payload.pos.z)) return;
      if (this.state.mode !== 'flight' || !this._modalClear()) return;
      const ctrl = this.state.render && this.state.render.cameraCtrl;
      if (!ctrl || typeof ctrl.requestLook !== 'function') return;
      ctrl.requestLook({ kind: 'heroBeat', subject: { pos: { x: payload.pos.x, z: payload.pos.z } } });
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
    // Spec2/02 §3, reduced to the live channels: the only answer a hit gets is the red vignette
    // wash on a hit ON the player, plus the hard-blow edge pulse in _onPlayerBlow. Camera
    // trauma, FOV punches of room cause and hit-stop sequencing are gone (R10 / I32) — the
    // camera moves only for the player's own hull taking a hard blow, and for hero beats.
    bus.on('combat:damage', committedImpact((p) => {
      if (!p) return;
      this._onPlayerBlow(p);
      if (p.origin && p.origin.kind === 'collision') return;
      const playerId = state.playerId;
      const isPlayer = p.isPlayer || (playerId != null && p.targetId === playerId);
      const playerInvolved = isPlayer || (playerId != null && p.attackerId === playerId);
      // Remote NPC combat must not paint the player's screen.
      if (!playerInvolved) return;
      // The player's own shot lands with no wash — the target's feel ladder is not the aim's.
      const playerCaused = playerId != null && p.attackerId === playerId
        && p.targetId !== playerId && !p.isPlayer;
      if (playerCaused) return;
      // Everything past here is a hit ON the player: one vignette ladder.
      const peak = hitVignettePeak(p);
      if (peak > 0) this._flashVignette(peak, 'hit');
    }), { committedPresentation: true });

    // Stun spark source: the streamed control-loss facts the kernel already publishes for the
    // statuses the player hull wears (combat/statuses.js). Tracked by status id so a refresh
    // re-apply is one entry and the matching expiry clears exactly that status.
    bus.on('combat:statusApplied', (p) => {
      if (!p || p.targetId !== state.playerId || !isStunStatusId(p.statusId)) return;
      (this._stunStatuses || (this._stunStatuses = new Set())).add(p.statusId);
    });
    bus.on('combat:statusExpired', (p) => {
      if (!p || p.targetId !== state.playerId || !this._stunStatuses) return;
      this._stunStatuses.delete(p.statusId);
    });

    // Player death is the single biggest beat in the game — red wash and a death cam (PQ-159.02)
    // so the wreck is a picture, not a cut.
    bus.on('player:death', () => {
      this._flashVignette(VIG_DEATH, 'death');
      const ctrl = this.state && this.state.render && this.state.render.cameraCtrl;
      // fh2-feel-frame-10: death is a queued look — the frame holds its last
      // composition (kind table: priority 3, hold 1.2 s, sticky). Controllers
      // without a queue keep the landed deathCam() call.
      if (ctrl && typeof ctrl.requestLook === 'function') {
        ctrl.requestLook({ kind: 'death', subject: null, priority: 3 });
      } else if (ctrl && typeof ctrl.deathCam === 'function') {
        ctrl.deathCam();
      }
    });

    // Telekinesis aim: a small zoom kiss on entry, driven here on the main thread where the camera
    // lives (the sim never sees state.render.cameraCtrl). Reduced motion skips it.
    bus.on('telekinesis:enter', () => {
      const st = this.state;
      const reduced = motionReducedFromSettings(st?.settings);
      const ctrl = st && st.render && st.render.cameraCtrl;
      if (!reduced && ctrl && typeof ctrl.pushZoom === 'function') ctrl.pushZoom(-0.05, 0.3);
    });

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
    //   arrive       → snap-down fov dip then ease (the drop-out-of-warp thud)
    // All gated on flight + no-modal + motion-reduce like the rest of the feel layer.
    const _warpGate = () => this.state.mode === 'flight' && this._modalClear()
      && !(this.state.settings && this.state.settings.video && this.state.settings.video.motionReduce);
    bus.on('jump:chargeStart', () => {
      if (!_warpGate()) return;
      this._postFov(2.5, 'jumpFov');   // anticipation kick
    });
    bus.on('jump:start', () => {
      if (!_warpGate()) return;
      this._postFov(6.0, 'jumpFov');   // warp-out punch
    });
    bus.on('jump:arrive', () => {
      if (!_warpGate()) return;
      // arrival: a brief fov DIP (negative punch) then it eases back — reads as decelerating out of warp.
      // We model the dip as a negative fov offset clamped so the composite never goes below ~0.5° floor.
      this._postFov(-3.0, 'jumpFov');
    });

    // Consequences arrive inside physics:impact dispatch; the only live part is the player's
    // own heavy-strike drawn squash. It never routes a camera effect.
    bus.on('physics:impact', (p) => this._onPhysicsImpact(p), { presentation: true });

    // Rated holy-shit moments (PQ-146.03). bulletTime rates `stunt:trickDetected` receipts and
    // publishes `moment:holyShit`; the only effect of the old beat that reached anything is the
    // audio stinger (audio/audioSystem.js consumes the id). Slow-mo, camera accents and FOV
    // punches are gone (R10 / I32).
    bus.on('moment:holyShit', (p) => this._onMoment(p));

    // Massline UVP fling feel — pure resolveMasslineFeelPunch; motionReduce suppresses vestibular.
    bus.on('tether:releaseRated', (p) => {
      const classification = p && (p.classification || p.tier || p.rating);
      this._applyMasslineFeelPunch({
        type: classification ? `tether.release.${classification}` : 'tether.release',
        rating: classification,
        tier: classification,
      });
    });
    bus.on('massline:tumbled', (p) => {
      const victim = p && state.entities && state.entities.get(p.victimId);
      const important = !!(victim && (
        victim.data && (victim.data.named || victim.data.ace || victim.data.displayName)
        || victim.flags && (victim.flags.named || victim.flags.ace || victim.flags.boss)
        || victim.data && victim.data.boss != null
      ));
      this._applyMasslineFeelPunch({
        type: 'massline.tumbled',
        important,
        named: important,
        ace: !!(victim && victim.flags && victim.flags.ace),
      });
    });
    bus.on('massline:tumbleEnd', (p) => {
      this._applyMasslineFeelPunch({ type: 'massline.tumbleEnd' });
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
      });
    });
  },

  _recordBodyImpactCompression(entityId, rating, normal, pos = null) {
    if (!this._bodyImpactCompression || entityId == null) return false;
    const state = this.state;
    if (!state || state.mode !== 'flight' || !this._modalClear()) return false;
    if (photoModeFeelPresentation(state).silencePunch) return false;
    const mr = motionReducedFromSettings(state.settings);
    return this._bodyImpactCompression.record(entityId, rating, normal, state, mr, pos);
  },

  // CX-018 Gap 1 only: the player's hull compresses on impact when struck by a body of twice
  // its mass or more (drawn-only; zero camera offset). Every camera-side collision answer is
  // refused by the camera law (R10), so the requesters are gone — the contact curve that sizes
  // body-side presentation is resolveCollisionFeel, called by the physics event path.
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
  },

  _onMoment(p) {
    if (!p) return;
    if (this.state.mode !== 'flight' || !this._modalClear()) return;
    if (this.state.settings && this.state.settings.video && this.state.settings.video.motionReduce) return;
    // CX-019 hard law: zero punch zoom on hits/stunts — the stunt grammar's own owner keeps its beat.
    if (p.presentationOwner === 'stuntGrammar') return;
    this.bus.emit('audio:cue', { id: BEAT_STINGER, importance: 0.9 });
  },

  // Massline punch, reduced to the one live channel: the vignette on a whip that carries one.
  // resolveMasslineFeelPunch's `fov` and `trauma` fields are unread here — the camera never
  // takes a room punch (R10 / I32); F-CAMERA owns the camera. A razor release's hero stop is
  // named by the sim's hero:beat and held by timeBeats.js, not by a camera hold here.
  _applyMasslineFeelPunch(event) {
    if (this.state.mode !== 'flight' || !this._modalClear()) return;
    const mr = this.state.settings && this.state.settings.video && this.state.settings.video.motionReduce;
    const punch = resolveMasslineFeelPunch(event, {
      motionReduce: !!mr,
      mode: this.state.mode,
    });
    if (!punch) return;
    if (punch.vig > 0) this._flashVignette(punch.vig, 'hit');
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

  /**
   * The Swarm champion hull a boss-down receipt belongs to, if it is still in the entity graph.
   * No alive filter: bossDown fires exactly when the census reaches alive===0, so the subject is
   * a dead body at capture time. Callers capture it at emit time (see the bossDown handler).
   */
  _bossBodyForWave(wave) {
    const ents = this.state && this.state.entities;
    if (!ents || typeof ents.values !== 'function' || wave == null) return null;
    for (const e of ents.values()) {
      if (e && e.data && e.data.boss
        && e.data.boss.kind === 'swarm' && e.data.boss.wave === wave) return e;
    }
    return null;
  },

  /**
   * Boss-break look (fh2-feel-frame-34, via fh2-feel-frame-10's queue): when a Swarm boss
   * breaks, the shot gives the break a beat — a short widen that holds, reads, then returns
   * to the player frame. The camera controller's requestLook (the director queue) answers
   * it when present; a controller without one keeps the landed push-zoom widening. Either
   * way it never fires while the player is mid-throw (Line latched, telekinesis aiming, or a slung
   * mass still being tracked), where the throw owns the frame.
   */
  _bossBreakLook(subject) {
    const st = this.state;
    if (!st || st.mode !== 'flight' || !this._modalClear()) return false;
    const ps = st.player || {};
    const midThrow = (ps.tether && ps.tether.active === true)
      || (ps.telekinesis && ps.telekinesis.phase === 'aim')
      || (ps.masslineImpacts && ps.masslineImpacts.tracking === true && ps.masslineImpacts.slung === true);
    if (midThrow) return false;
    const ctrl = st.render && st.render.cameraCtrl;
    if (!ctrl) return false;
    const cfg = CAMERA_FRAMING_CONFIG.bossFraming || {};
    const holdS = Number.isFinite(cfg.breakHoldS) ? cfg.breakHoldS : 0.9;
    const returnS = Number.isFinite(cfg.breakReturnS) ? cfg.breakReturnS : 0.6;
    if (typeof ctrl.requestLook === 'function') {
      ctrl.requestLook({ kind: 'bossBreak', subject: subject || null, priority: 3, holdS, returnS });
      return true;
    }
    if (typeof ctrl.pushZoom !== 'function') return false;
    const reduced = motionReducedFromSettings(st.settings);
    if (reduced) return false;
    const factor = Number.isFinite(cfg.breakZoomFactor) ? cfg.breakZoomFactor : 0.12;
    ctrl.pushZoom(factor, holdS + returnS);
    return true;
  },

  /**
   * Boss-entrance look (fh2-feel-frame camera-look-callers, via the one queue): the room
   * introduces its champion with a short fit on the hull, then the shot returns to the
   * player. Unlike the break beat there is no mid-throw refusal — the director's queue
   * ranks the entrance above a held lock/Line by design (the introduction is the beat).
   * The kind row owns priority/hold/return; this only names the subject.
   */
  _bossEntranceLook(subject) {
    const st = this.state;
    if (!st || st.mode !== 'flight' || !this._modalClear()) return false;
    const ctrl = st.render && st.render.cameraCtrl;
    if (!ctrl || typeof ctrl.requestLook !== 'function') return false;
    ctrl.requestLook({ kind: 'bossEntrance', subject: subject || null, priority: 3 });
    return true;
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

  // Flash the damage vignette. `vigCls` selects which vignette gradient ('hit'|'death'|null).
  // Vignette: swap gradient class and raise opacity toward the peak. The full profile snaps to
  // the authored peak; a stretched profile swells to its softened peak and holds it instead.
  _flashVignette(vigPeak, vigCls) {
    // Keep camera feedback out of modal screens and non-flight routes.
    if (this.state.mode !== 'flight') return;
    if (!this._modalClear()) return;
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

  // True when no modal screen is open (screenManager maintains state.ui.screenStack).
  // We treat "any open screen" as "do not steal the freeze" — pause/save/mainMenu all open one.
  _modalClear() {
    const ui = this.state.ui || {};
    const stack = ui.screenStack || ui.screens;
    return !ui.docked && (!stack || stack.length === 0);
  },

  _resetBeats({ keepStunStatuses = false } = {}) {
    this._pendingSwarmBossLook = null;
    this._pendingSwarmBossSubject = null;
    this._pendingSwarmBossEntrance = null;
    if (!keepStunStatuses && this._stunStatuses) this._stunStatuses.clear();
    if (this._stunSpark) { this._stunSpark.sinceS = 0; this._stunSpark.active = false; }
  },

  // The render submission owner reads this lease before any stage/prewarm/world draw.
  // A death sheet may retain it; Photo, navigation, docks and route changes may not.
  isDeathBellFrameHeld(state = this.state) {
    const stack = state && state.ui && state.ui.screenStack;
    const deathSheet = Array.isArray(stack) && stack.length === 1 && stack[0] === 'gameOver';
    const video = state && state.settings && state.settings.video;
    if (state !== this.state || !state || (state.mode !== 'flight' && !(state.mode === 'paused' && deathSheet))
        || state.ui?.docked || (Array.isArray(stack) && stack.length > 0 && !deathSheet)
        || state.render?.photoMode?.active || getLoadSession(state.render)?.holds.sectorShellAdmission
        || video?.motionReduce || video?.flashReduce
        || state.settings?.accessibility?.flashReduce) this._deathBellFrameHoldS = 0;
    return this._deathBellFrameHoldS > 0;
  },

  // Stun spark: while a control-loss status is worn, pulse the existing blue hull-spark cue
  // (the ship.rcsDisrupt style tumbleStates already emits) on the 0.2 s cadence at the player
  // hull. Presentation only — the cue moves no state and applies no impulse.
  _stepStunSpark(frameDt, photoFeel) {
    const stunned = !!(this._stunStatuses && this._stunStatuses.size > 0);
    const due = stepStunSparkCadence(
      this._stunSpark || (this._stunSpark = { sinceS: 0, active: false }), stunned, frameDt);
    if (!due) return;
    const state = this.state;
    if (!state || state.mode !== 'flight' || !this._modalClear()) return;
    if (photoFeel.silencePunch) return;
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    if (!player || player.alive === false || !player.pos
      || !Number.isFinite(player.pos.x) || !Number.isFinite(player.pos.z)) return;
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    this.bus.emit('presentation:vfxCue', {
      id: 'ship.rcsDisrupt',
      lane: 'combat',
      position: { x: player.pos.x, z: player.pos.z },
      particles: 10,
      lights: 1,
      magnitude: 1,
      material: 'ion',
      targetId: state.playerId,
      flashReduced: resolveVfxAccessibilityProfile(state.settings).id !== 'full',
    });
  },

  // `frameDt` is the presented world-frame delta: beats, punches and speed effects tied to world
  // events slow with bullet time and hold with the world. `wallDt` is the unscaled present step:
  // the screen-space damage vignette and hard-blow edge pulse fade on it, so a hit taken just
  // before bullet time or the level-up pick does not paint the screen red for seconds.
  frame(frameDt, state, wallDt = frameDt) {
    // We keep using the ctx-cached state reference; the registry passes the live state too.
    void state;
    const overlayDt = Number.isFinite(wallDt) ? Math.max(0, wallDt) : 0;

    // Champion entrance: the intro arms at plan time; fire once the live champion hull
    // exists (it lands at wave start, on its own schedule). Stays armed across the
    // gap, and dies with its wave — a stale arm never ambushes a later round.
    if (this._pendingSwarmBossEntrance !== null) {
      const wave = this._pendingSwarmBossEntrance;
      const st = this.state;
      if (!st || st.run?.wave !== wave) {
        this._pendingSwarmBossEntrance = null;
      } else {
        const subject = this._bossBodyForWave(wave);
        if (subject && subject.alive !== false && this._bossEntranceLook(subject)) {
          this._pendingSwarmBossEntrance = null;
        }
      }
    }
    if (this._pendingSwarmBossLook !== null) {
      const wave = this._pendingSwarmBossLook;
      const subject = this._pendingSwarmBossSubject;
      this._pendingSwarmBossLook = null;
      this._pendingSwarmBossSubject = null;
      const st = this.state;
      if (st.run?.wave === wave && st.mode === 'flight' && this._modalClear()
        && !getLoadSession(st.render)?.holds.sectorShellAdmission && !photoModeFeelPresentation(st).silencePunch
        && beatEffectsAllowed(st)) {
        this._bossBreakLook(subject);
      }
    }

    if (this.isDeathBellFrameHeld(this.state)) {
      this._deathBellFrameHoldS = Math.max(0, this._deathBellFrameHoldS
        - (Number.isFinite(frameDt) ? Math.max(0, frameDt) : 0));
    }

    const photoFeel = photoModeFeelPresentation(this.state);
    if (this._bodyImpactCompression) {
      if (this.state && this.state.render) {
        this.state.render.bodyImpactCompression = this._bodyImpactCompression;
      }
      if (photoFeel.silencePunch) {
        this._bodyImpactCompression.clear();
      } else {
        const mr = motionReducedFromSettings(this.state?.settings);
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

    // ---- stun spark on the hull (ship never ignores you) ----
    this._stepStunSpark(frameDt, photoFeel);

    // ---- speed-lines overlay ----
    this._updateSpeedLines(frameDt);
  },
};
