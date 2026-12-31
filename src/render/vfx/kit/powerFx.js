// PowerFx — the five powers drawn with the VFX kit (ring-family particles and
// boundary lines, HeroLight flashes from the shared event-light pool, the existing distortion
// target). It listens to the same bus receipts the simulation already publishes and reads
// `state.fields.active` / entities; it never writes simulation state and never uses sim RNG.
//
// Each power is a SHOT: what the player sees at 0 ms, 80 ms, 250 ms, 1 s, what light lands, and
// what matter moves, chosen so the effect itself teaches what the power does.
//
// Per-frame budget (enforced here): <= SPARK_BUDGET_PER_CAST particles per cast, <= 1 HeroLight
// per cast, <= 1 distortion lens per cast; two draws total for the whole kit.
import * as THREE from 'three';
import { weaponImpactGrammarFor } from '../../../data/vfxProfiles.js';
import { motionReducedFromSettings } from '../../vfxAccessibility.js';
import { sparkSpec, SPARK_SHAPE, SPARK_ADD, SPARK_HELD } from './sparkLook.js';
import { createKitSparks } from '../gpuParticlePool.js';
import { ForceSheetField, sheetSpec, SHEET_KIND } from './forceSheets.js';
import {
  emitBombPower,
  emitLancePaint,
  emitLanceStrike,
  emitSmartBomb,
  emitPinAnchorFired,
  emitPinAnchorLanding,
  emitPinStakeCast,
  emitPinStaked,
  emitPinStakeReleased,
  emitPlowLaunchedPower,
  emitPullPower,
  sustainPullPower,
  emitPullReleaseAfterglow,
  emitShoveEcho,
  emitShovePower,
  sustainShovePower,
  sustainEnergisedTrails,
  sustainLiveCharges,
  sustainPinAnchor,
  sustainPinStakes,
  sustainPlowPower,
} from './powerVisuals.js';
import { isVfxBudgetActive } from '../vfxBudget.js';
import { fieldEmitterHeight } from '../../forceLanguage/fieldEmitterHeight.js';
import { doctrineDangerTellEnds, doctrineTellPresentationTick, isRequiredDoctrineDangerTell, resolveDoctrineDangerTellSource } from '../../../runtime/requiredCombatOutcomes.js';
import { drawnBody } from '../../frameView.js';
import { emitSheet, emitSustainedSheet, powerBody } from './powerVisualShared.js';

// The tell source at its drawn pose; one scratch per reader, read within the same call.
const _tellDrawn = { pos: { x: 0, z: 0 } };
const _tellUpdateDrawn = { pos: { x: 0, z: 0 } };
const _tellTargetDrawn = { pos: { x: 0, y: 0, z: 0 } };
const _powerDrawn = { pos: {} };
import { enemyJobFor, enemyTellJobFor, enemyTellKey, ENEMY_TELLS } from '../../../data/enemyJobs.js';
import { worldNowFor } from '../../worldFrame.js';
import { clearPlowRims, createPlowRimPrecompileMesh } from '../../forceLanguage/plowRim.js';
import { hash32 } from '../../../core/rng.js';

// Tell colours: the job palette (minimap CONTACT_JOB_PALETTE), lifted to HDR.
const TELL_COLORS = Object.freeze({
  burst: [3.2, 1.6, 0.45], reach: [3.2, 2.0, 0.85], seize: [3.2, 1.25, 0.36], deny: [3.0, 1.5, 0.43],
  rush: [3.0, 0.8, 0.6], wall: [3.0, 1.15, 0.65], skirmish: [3.0, 0.98, 0.64], source: [3.0, 0.63, 0.31], default: [3.0, 0.9, 0.6],
});

const TAU = Math.PI * 2;
// Pilot tree branch tints (progression lead).
const BRANCH_HEX = Object.freeze({ gunner: 0xf2b950, bruiser: 0xff6f4a, rigger: 0x4fd3e8, conjurer: 0xb68cff, juggernaut: 0x86d96f, ghost: 0x9fb6dc, trader: 0xe7c873, prospector: 0xdba466, builder: 0x8fc7a8 });
// Arena machinery registers its fields with `planted: true`; a power's deploy receipt does not.
// Reach cards (Wide Bore) grow a power well past any fixed size, so size never decides this.
export const POWER_FIELD_MAX_RADIUS = 220; // legacy export: the boundary-line weight for unknown fields

// Shove's pressure front follows the same linear 0.35 s sweep as its simulation punch.
export const SHOVE_FRONT_S = 0.35;
const SHOVE_EASE = 1;
/** Seconds after the cast at which the Shove front reaches distance d of a field of radius R. */
export function shoveFrontDelay(d, R) {
  const e = Math.max(0, Math.min(1, d / Math.max(1, R)));
  return SHOVE_FRONT_S * e;
}

// Deterministic cosmetic stream (no Math.random, no sim RNG).
function hashString(text) {
  return hash32(String(text));
}
function unit(seed, i) {
  let n = (seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// Contact and cast listeners can share these immutable flag pairs.
const POWER_REDUCTION = Object.freeze([
  Object.freeze({ motion: false, flash: false }), Object.freeze({ motion: true, flash: false }),
  Object.freeze({ motion: false, flash: true }), Object.freeze({ motion: true, flash: true }),
]);

function reducedFlags(state) {
  const v = state && state.settings && state.settings.video;
  const a = state && state.settings && state.settings.accessibility;
  const motion = motionReducedFromSettings(state?.settings) || a?.reducedMotion || a?.motionReduce;
  const flash = v?.flashReduce || a?.flashReduce || a?.reducedFlash;
  return POWER_REDUCTION[(motion ? 1 : 0) | (flash ? 2 : 0)];
}

const LAMP_WHITE = Object.freeze([3.1, 3.3, 3.6]);

// Patrol Lawman: two white lamps on the prow, two beats (one per siren chirp), throwing two
// headlight lanes down the run it is about to make.
function emitProwLamps(field, e, x, z, k) {
  const h = Number.isFinite(e.rot) ? e.rot : 0;
  const fx = Math.cos(h), fz = Math.sin(h);
  const r = Math.max(7, Math.min(36, e.radius || 10));
  const still = field.reduced?.motion || field.reduced?.flash;
  const beat = still ? 0.75 : 0.35 + 0.65 * Math.abs(Math.sin(TAU * Math.min(1, k)));
  const length = 70 + (still ? 90 : 130 * k);
  for (let side = -1; side <= 1; side += 2) {
    const lx = x + fx * r * 0.8 - fz * side * r * 0.52;
    const lz = z + fz * r * 0.8 + fx * side * r * 0.52;
    emitTellLight(field, (e.pos.y ?? 0) + 2 + r * 0.54, lx, lz, Math.max(2.4, r * (0.24 + 0.14 * beat)), 0.55 + beat, LAMP_WHITE);
    field._lane(lx, lz, lx + fx * length, lz + fz * length, LAMP_WHITE, 0.14 + 0.3 * beat, !still, field.time);
  }
}

// Customs Cutter: the dish on the nose fills, and the two floor edges show the arc its fixed guns
// can really fire into, read from the mounts it is carrying.
function emitDishCone(field, e, x, z, k, c) {
  const h = Number.isFinite(e.rot) ? e.rot : 0;
  const r = Math.max(7, Math.min(36, e.radius || 10));
  const still = field.reduced?.motion || field.reduced?.flash;
  const nx = x + Math.cos(h) * r * 0.9, nz = z + Math.sin(h) * r * 0.9;
  const y = (e.pos.y ?? 0) + 2 + r * 0.54;
  emitTellLight(field, y, nx, nz, r * (0.3 + 0.55 * k), 0.45 + 0.85 * k, c);
  emitTellLight(field, y + 0.4, nx, nz, r * (0.1 + 0.2 * k), 0.7 + 0.9 * k, LAMP_WHITE);
  let arc = 0, range = 0;
  for (const weapon of e.data?.weapons || []) {
    if (weapon?.tracking !== 'fixed' || !(weapon.gimbalArc > 0) || !(weapon.range > 0)) continue;
    arc = Math.max(arc, weapon.gimbalArc);
    range = Math.max(range, weapon.range);
  }
  if (!(range > 0)) return;
  for (let side = -1; side <= 1; side += 2) {
    const a = h + side * arc;
    field._lane(nx, nz, nx + Math.cos(a) * range, nz + Math.sin(a) * range, c,
      still ? 0.8 : 0.3 + 0.9 * k, false, field.time, 1.3);
  }
}

function emitHullTell(field, signal, e, x, z, k, duration, c) {
  if (signal.pattern === 'lamps') return emitProwLamps(field, e, x, z, k);
  if (signal.pattern === 'dish') return emitDishCone(field, e, x, z, k, c);
  if (signal.color) c = signal.color;
  const h = Number.isFinite(e.rot) ? e.rot : 0;
  const fx = Math.cos(h), fz = Math.sin(h);
  const r = Math.max(7, Math.min(36, e.radius || 10));
  const still = field.reduced?.motion || field.reduced?.flash;
  const phase = still ? 0 : TAU * k * duration * signal.hz;
  const pulse = still ? 0.6 : 0.5 + 0.5 * Math.cos(phase);
  const y = (e.pos.y ?? 0) + 2 + r * 0.54;
  let forward = 0, side = 0, dx = fx, dz = fz, span = 0;
  let size = 0.4, gain = 1;
  const load = still ? 0.7 : k * k * (3 - 2 * k); // eased wind-up, held at one pose for reduced motion
  switch (signal.pattern) {
    // As the fork closes the centre jet fills in, staying hot through the pass.
    case 'exhaust': forward = -0.87; size = 0.52 + 0.34 * load; gain = 0.65 + 0.65 * load; break;
    case 'fuse':
      forward = k < 1 / 3 ? -0.48 : k < 2 / 3 ? 0 : 0.48;
      size = 0.65 + 0.5 * k; break;
    // Draw the charge along the rail and pinch it down as it reaches the bore.
    case 'barrel': forward = 0.92; span = 0.45 + 0.74 * load; size = 0.36 - 0.13 * load; gain = 0.45 + 1.05 * load; break;
    // Two charges run up the Picket's open cells to the orange nose lamps.
    case 'rack':
      forward = 0.12 + 0.56 * load; side = 0.17; size = 0.2 + 0.15 * load; gain = 0.55 + 0.85 * load;
      emitTellLight(field, y, x + (fx * forward + fz * side) * r, z + (fz * forward - fx * side) * r, r * size, gain, c);
      break;
    case 'prow': forward = 0.67; dx = -fz; dz = fx; span = 1.5; size = 0.27; gain = 0.8 + 0.5 * pulse; break;
    case 'wings':
      emitTellLight(field, y, x - fz * r * 0.82, z + fx * r * 0.82, r * 0.4, still ? 0.95 : 0.28 + pulse, c);
      side = -0.82; gain = still ? 0.95 : 1.28 - pulse; break;
    case 'rotor': forward = 0.62 * Math.cos(phase); side = 0.62 * Math.sin(phase);
      emitTellLight(field, y, x - (fx * forward - fz * side) * r, z - (fz * forward + fx * side) * r, r * 0.29, 0.62, c);
      break;
    case 'hook': forward = 0.91; side = 0.48 * Math.sin(phase); gain = 1.25; break;
    case 'bay': forward = -0.27; size = 0.83 + 0.12 * pulse; gain = 0.55 + 0.66 * k; break;
    // The plough blade heats from its middle out: full width and white is when it comes.
    case 'blade':
      forward = 0.86; dx = -fz; dz = fx; span = 0.5 + 1.9 * load; size = 0.2 + 0.14 * load; gain = 0.7 + 0.7 * load;
      c = [c[0], c[1] + (3.0 - c[1]) * load, c[2] + (2.8 - c[2]) * load]; break;
    // One tall vane swings from the stern round to the bow.
    case 'vane': {
      const a = h + Math.PI * (1 - load);
      dx = Math.cos(a); dz = Math.sin(a); span = 1.5; size = 0.2; gain = 0.7 + 0.8 * load;
      forward = 0.75 * Math.cos(a - h); side = 0.75 * Math.sin(a - h); break;
    }
    // The winch hauls a bar of light down the spine, then lets fly.
    case 'winch': forward = 0.9 - 1.7 * load; dx = -fz; dz = fx; span = 1.1; size = 0.22; gain = 0.7 + 0.6 * load; break;
    // Two edges of a wedge close on the nose.
    case 'wedge': {
      const a = 0.95 - 0.7 * load;
      bar(field, x, y, z, h, r, 0.15, -0.62 * (1 - 0.45 * load), a, 1.3, 0.2, 0.6 + 0.8 * load, c);
      forward = 0.15; side = 0.62 * (1 - 0.45 * load); span = 1.3; size = 0.2; gain = 0.6 + 0.8 * load;
      dx = Math.cos(h - a); dz = Math.sin(h - a); break;
    }
    // Two stern gates wink in turn, quicker as the first mine arms.
    case 'gates': {
      const on = still ? 0.7 : Math.cos(TAU * k * k * duration * signal.hz) > 0 ? 1.4 : 0.15;
      bar(field, x, y, z, h, r, -0.86, -0.5, Math.PI / 2, 0.6, 0.2, on, c);
      forward = -0.86; side = 0.5; dx = -fz; dz = fx; span = 0.6; size = 0.2; gain = still ? 0.7 : 1.55 - on; break;
    }
    // Two gun drums, one on each flank: a short bar whirling the other way to its twin.
    case 'drums':
      bar(field, x, y, z, h, r, 0.2, -0.85, phase, 1.1, 0.22, 0.8 + 0.7 * load, c);
      forward = 0.2; side = 0.85; span = 1.1; size = 0.22; gain = 0.8 + 0.7 * load;
      dx = Math.cos(h - phase); dz = Math.sin(h - phase); break;
    // Shutters folded along the hull swing out to a wall.
    case 'shutters': {
      const a = Math.PI / 2 * load;
      bar(field, x, y, z, h, r, 0.35, -0.7, -a, 1.4, 0.18, 0.6 + 0.6 * load, c);
      forward = 0.35; side = 0.7; span = 1.4; size = 0.18; gain = 0.6 + 0.6 * load;
      dx = Math.cos(h + a); dz = Math.sin(h + a); break;
    }
    // Two crossed vanes open through the middle of the hull and grow past its edge.
    case 'vanes':
      bar(field, x, y, z, h, r, 0, 0, -Math.PI / 4, 0.6 + 1.9 * load, 0.16, 0.5 + 0.8 * load, c);
      span = 0.6 + 1.9 * load; size = 0.16; gain = 0.5 + 0.8 * load;
      dx = Math.cos(h + Math.PI / 4); dz = Math.sin(h + Math.PI / 4); break;
    // Two pale glints far off the hull slide in until they meet on it.
    case 'shimmer': {
      const out = 2.6 * (1 - load);
      bar(field, x, y, z, h, r, out, 0, Math.PI / 2, 1.2, 0.14, 0.4 + load, c);
      forward = -out; dx = -fz; dz = fx; span = 1.2; size = 0.14; gain = 0.4 + load; break;
    }
    // Three strobes on the mast, a beat apart.
    case 'mast': size = 0.62; gain = still ? 0.9 : Math.sin(TAU * 3 * k) > 0 ? 1.7 : 0.12; break;
  }
  emitTellLight(field, y, x + (fx * forward - fz * side) * r, z + (fz * forward + fx * side) * r,
    Math.max(1.45, r * size), gain, c, dx, dz, span * r);
}

/** A second bar of light at (forward, side) hull radii, turned `angle` from the nose. */
function bar(field, x, y, z, h, r, forward, side, angle, span, size, gain, c) {
  const fx = Math.cos(h), fz = Math.sin(h);
  emitTellLight(field, y, x + (fx * forward - fz * side) * r, z + (fz * forward + fx * side) * r,
    Math.max(1.45, r * size), gain, c, Math.cos(h + angle), Math.sin(h + angle), span * r);
}

function emitTellLight(fx, y, x, z, size, gain, c, dx = 0, dz = 0, span = 0) {
  // A streak's bright core is about 15% of its quad. Hold a thin readable
  // centre at fighting distance, with a hard world cap for far-away hulls.
  const pixel = fx.host?.wuPerPx?.(x, z) || 0;
  size = Math.max(size, span ? Math.min(5, 5 * pixel) : Math.min(12, 11 * pixel));
  const r = c[0] * gain, g = c[1] * gain, b = c[2] * gain;
  fx._spark(x, y, z, span ? dx * 4 : 0, 0, span ? dz * 4 : 0,
    fx.time, 0.055, size, size, SPARK_HELD, span / 4, r, g, b, r, g, b,
    span ? SPARK_SHAPE.STREAK : SPARK_SHAPE.GLOW, SPARK_ADD);
}

// Fork during wind-up, then pull parallel as the pilot commits.
function emitWaspBackbeat(field, e, x, z, k, committed, c) {
  const still = field.reduced?.motion || field.reduced?.flash;
  const lateral = still ? 0.98 : committed ? 0.42 : 0.42 + 0.56 * Math.min(k / 0.6, (1 - k) / 0.4);
  const length = still ? 1.6 : committed ? 2.4 : 1.1 + 0.9 * k;
  const gain = still ? 1.15 : committed ? 1.6 : 0.8 + 0.7 * k;
  const h = Number.isFinite(e.rot) ? e.rot : 0;
  const fx = Math.cos(h), fz = Math.sin(h);
  const r = Math.max(7, Math.min(36, e.radius || 10));
  const y = (e.pos.y ?? 0) + 2 + r * 0.54;
  const aftX = x - fx * r * 0.87, aftZ = z - fz * r * 0.87;
  for (let side = -1; side <= 1; side += 2) {
    emitTellLight(field, y, aftX - fz * side * r * lateral, aftZ + fx * side * r * lateral,
      Math.max(1.8, r * 0.23), gain, c, -fx, -fz, r * length);
  }
}

export class PowerFx {
  /**
   * @param {THREE.Object3D} scene
   * @param {{toLocal:Function, flashLight?:Function, distortion?:Function}} host
   */
  constructor(scene, host = {}) {
    this.scene = scene;
    this.host = host;
    this.sparks = createKitSparks(scene);
    this.sheets = new ForceSheetField(scene);
    this.p = sparkSpec();
    this.sheet = sheetSpec();
    this.local = { x: 0, z: 0 };
    this.time = 0;
    this.lastSim = null;
    this.echoes = new Map(); // fieldId -> { x, z, R, next, seed } (local coords)
    this.wells = new Map(); // fieldId -> live Pull state (local coords)
    this.pin = null;
    this.plow = null;
    this.castFields = new Set();
    this.sched = [];        // future distortion lenses (a ripple riding a front)
    this.trails = new Map(); // entity id -> { from, until, r, g, b } launched-body trails
    this.stats = { casts: 0, particles: 0, sheets: 0, lights: 0, boundaries: 0 };
    this.reduced = { motion: false, flash: false };
    this.budgetActive = false;
    this._seen = new Set();
    this._chargeBlinkNext = new Map();
    this._chargeSeenAt = new Map();
    this.activeStakes = new Map();
    this._plowPocket = [];
    this._powerLights = new Map();
  }

  /** Retain one existing pooled source for a stable power instance. */
  powerLight(key, spec) {
    let source = this._powerLights.get(key);
    if (!source) {
      source = { x: 0, y: 12, z: 0, color: 0xffffff, intensity: 0, radius: 0, until: 0 };
      this._powerLights.set(key, source);
    }
    source.x = spec.x; source.y = Number.isFinite(spec.y) ? spec.y : 12; source.z = spec.z;
    source.color = spec.color; source.intensity = spec.intensity; source.radius = spec.radius;
    source.until = Number.isFinite(spec.until) ? spec.until : this.time + 1 / 30;
    return this.host.setPowerLight ? this.host.setPowerLight(key, source) : false;
  }

  releasePowerLight(key) {
    this.host.releasePowerLight?.(key);
    this._powerLights.delete(key);
  }

  _expirePowerLights() {
    for (const [key, source] of this._powerLights) {
      if (this.time >= source.until) this.releasePowerLight(key);
    }
  }

  _toLocal(x, z) {
    if (this.host.toLocal) return this.host.toLocal(x, z, this.local);
    this.local.x = x; this.local.z = z; return this.local;
  }

  /**
   * Draw all kit programs once, invisibly, as soon as the fight starts, so the first power cast
   * does not compile shaders mid-fight (measured: a ~1 s stall on the owner's GPU).
   */
  warm() {
    const t = this.time;
    this._spark(0, -5000, 0, 0, 0, 0, t, 0.3, 0.01, 0.01, 0, 0, 0, 0, 0, 0, 0, 0, SPARK_SHAPE.GLOW, SPARK_ADD);
    this.stats.particles--;
    Object.assign(this.sheet, {
      x0: 0, y0: -5000, z0: 0, birth: t, p1: 0, p2: 1, p3: 2, life: 0.3,
      w0: 0.1, w1: 0.1, height: 0.01, bow: 0.2,
      r0: 0, g0: 0, b0: 0, kind: SHEET_KIND.BOW_WALL, r1: 0, g1: 0, b1: 0, matter: 0,
      alpha: 0.0001, seed: 0, speed: 1, ease: 2,
    });
    this.sheets.emit(this.sheet);
  }

  onOutcome(p, state) {
    if (!p || p.ownerId !== state?.playerId) return;
    if (p.power === 'pin' || p.power === 'rig') {
      if (p.power === 'pin' && this.pinAttempt && p.targetId === this.pinAttempt.id
        && p.targetGeneration === this.pinAttempt.generation && !p.accepted) this.pinAttempt = null;
      if (!p.accepted && p.result !== 'miss') {
        const source = powerBody(state, p.ownerId, _powerDrawn);
        if (!source || !Number.isFinite(source.rot)) return;
        const { x, z } = this._toLocal(source.pos.x, source.pos.z);
        const r = source.radius || 10;
        const { motion, flash } = reducedFlags(state);
        // An open return stroke at the emitter. No receiver grip on denial.
        for (const side of [-1, 1]) {
          emitSheet(this, x, (source.pos.y || 0) + 4, z, this.time,
            source.rot + side * 0.48, r + (motion ? 3 : 8), r + 3, 0.16,
            7, 3, flash ? 1.4 : 2.5, 1, 2, 1, 0.3, SHEET_KIND.CLAMP_VANE,
            1, 0.5, 0.12, 0.75, flash ? 0.5 : 0.85, 0.2, 1, 1);
        }
      }
      // The launch vector belongs to plowLaunched, never the change in velocity.
      return;
    }
    if (!p.accepted) return;
    if (p.power === 'pull' || p.power === 'shove') {
      for (const hit of p.contacts || []) {
        const st = this.activeStakes.get(hit.targetId);
        if (!st || st.generation !== hit.targetGeneration) continue;
        const load = Math.hypot(hit.dx, hit.dz);
        if (!(load > 0)) continue;
        st.loadAngle = Math.atan2(hit.dz, hit.dx);
        st.load = Math.min(1, Math.log1p(load) * 0.55);
        st.loadAt = this.time;
      }
      return;
    }
    if (p.power !== 'bomb' || reducedFlags(state).motion) return;
    const hit = p.contacts?.find(row => row.targetId === p.targetId);
    if (!hit || hit.effect === 'stake') return;
    const speed = Math.hypot(hit.dx, hit.dz);
    if (!(speed > 0)) return;
    const body = powerBody(state, hit.targetId, _powerDrawn);
    if (!body || body.generation !== hit.targetGeneration) return;
    const { x, z } = this._toLocal(body.pos.x, body.pos.z);
    const ux = hit.dx / speed, uz = hit.dz / speed;
    const width = Math.min(5, Math.max(1.8, (this.host.wuPerPx?.(x, z) || 1) * 2));
    const edge = (body.radius || 6) + width;
    const v = Math.min(260, width * 20 + 38 * Math.log1p(speed));
    const gain = this.reduced.flash ? 0.45 : 1;
    for (let side = -1; side <= 1; side += 2) {
      this._spark(x - uz * edge * side, (body.pos.y || 0) + 2, z + ux * edge * side,
        ux * v, 0, uz * v, this.time, 0.18, width, 0.35, 0, 0.13,
        3 * gain, 1.8 * gain, 0.8 * gain, 0.6, 0.4, 0.2, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
  }

  /** Bus receipt: a field was deployed. */
  onFieldDeployed(payload, state) {
    if (!payload || !payload.center) return;
    this.reduced = reducedFlags(state);
    const R = Number(payload.radius) || 0;
    if (payload.planted === true) return;
    if (this.castFields.size > 64) this.castFields.clear();
    if (payload.fieldId != null) this.castFields.add(String(payload.fieldId));
    if (payload.kind === 'repulsor' && R > 0) {
      this.shove(payload.center.x, payload.center.z, R, payload.fieldId, state);
    } else if (payload.kind === 'well' && R > 0) {
      this.pull(payload.center.x, payload.center.z, R, payload.fieldId, state);
    }
  }

  /** Radial Shove: three open pressure fronts sweep the real footprint in 0.35 s. */
  shove(gx, gz, R, fieldId, state) {
    const seed = hashString(`${fieldId}:${Math.round(this.time * 1000)}`);
    emitShovePower(this, gx, gz, R, fieldId, state, { shoveFrontDelay, SHOVE_FRONT_S, SHOVE_EASE, seed });
  }

  pull(gx, gz, R, fieldId, state) {
    const seed = hashString(String(fieldId) + ':' + Math.round(this.time * 1000));
    emitPullPower(this, gx, gz, R, fieldId, state, { seed });
  }

  pullMarked(p, state) {
    const well = this.wells.get(String(p?.fieldId));
    if (!well || p.targetId == null || this.reduced.motion) return;
    const body = powerBody(state, p.targetId, _powerDrawn);
    if (!body || (p.targetGeneration != null && p.targetGeneration !== body.generation)) return;
    well.markedId = body.id;
    well.markedLife = body.generation;
  }

  _pullMotes(x, z, R, seed, base, n, t0, y = 0) {
    // Motes start on the rim and fall the whole radius in ~0.9 s (r(t) = R - a t^2 / 2), spiralling.
    const p = this.p;
    for (let i = 0; i < n; i++) {
      const a = unit(seed, base + i) * TAU;
      const rho = R * (0.82 + 0.18 * unit(seed, base + 5000 + i));
      const fallS = 0.75 + 0.35 * unit(seed, base + 9000 + i);
      p.x = x + Math.cos(a) * rho; p.y = y + 1.3; p.z = z + Math.sin(a) * rho;
      p.vx = 0; p.vy = 0; p.vz = 0; p.birth = t0 + 0.04 * unit(seed, base + 7000 + i); p.life = fallS * 0.97;
      p.size0 = 2.0; p.size1 = 1.2; p.drag = 0; p.stretch = 0.08;
      p.r0 = 0.9; p.g0 = 1.0; p.b0 = 2.4; p.r1 = 4.5; p.g1 = 3.8; p.b1 = 7.5; p.shape = SPARK_SHAPE.STREAK; p.blend = SPARK_ADD;
      p.cx = x; p.cz = z; p.accel = (2 * rho) / (fallS * fallS); p.swirl = 0.9 + 0.5 * unit(seed, base + 8000 + i);
      this.sparks.emit(p);
      this.stats.particles++;
    }
  }

  _sustainWells(state) { sustainPullPower(this, state); }

  /** Bomb: 0.075 s ignition sparks, a 3x-host fireball, a 0.25 s room pulse and 6 s deck scorch. */
  bomb(gx, gz, radius, id, opts = null) {
    const seed = hashString('bomb:' + String(id) + ':' + Math.round(this.time * 1000));
    emitBombPower(this, gx, gz, radius, id, opts, seed);
  }

  /**
   * A light body going off (light:blast): the bomb's language cut to the row's size. Sparks only, so
   * a step full of them takes no light, decal or sheet from anything the pilot did, and allocates nothing.
   */
  lightBlast(gx, gz, radius) {
    const local = this._toLocal(gx, gz), x = local.x, z = local.z, t = this.time;
    const R = Math.max(8, Math.min(64, Number(radius) || 24));
    const seed = this._lightBlasts = ((this._lightBlasts || 0) + 1) | 0;
    this.sparks.crowd = true;
    this._spark(x, 2.4, z, 0, 0, 0, t, 0.09, R * 0.22, R * 0.36, 0, 0, 9, 5, 1.6, 2.4, 0.6, 0.12, SPARK_SHAPE.GLOW, SPARK_ADD);
    this._spark(x, 1.6, z, 0, 0, 0, t, 0.3, R * 0.35, R * 0.8, 0, 0, 1.8, 0.55, 0.09, 0.3, 0.06, 0.012, SPARK_SHAPE.PUFF, SPARK_ADD);
    const streaks = this.reduced.motion ? 4 : 7;
    for (let i = 0; i < streaks; i++) {
      const a = (i + 0.6 * unit(seed, i)) / streaks * TAU, v = R * (4.5 + 2.5 * unit(seed, 10 + i));
      // With drag 5 a streak stops about v / 5 out: at the edge of what the blast reaches.
      this._spark(x, 2, z, Math.cos(a) * v, 0, Math.sin(a) * v, t, 0.22, 1.2, 0.35, 5, 0.03,
        7, 3.4, 0.7, 2.2, 0.5, 0.1, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
    this.sparks.crowd = false;
  }

  /** A bought strike: the Smart Bomb going off, the Orbital Lance painted, the Lance landing. */
  callin(kind, p) {
    const seed = hashString(`${kind}:${Math.round(this.time * 1000)}`);
    if (kind === 'bomb') emitSmartBomb(this, p.pos.x, p.pos.z, p.radius, seed);
    else if (kind === 'paint') emitLancePaint(this, p.pos.x, p.pos.z, p.radius, p.leadS, seed);
    else emitLanceStrike(this, p.pos.x, p.pos.z, p.radius, seed);
  }

  pinFired(p, state) {
    const seed = hashString('pin:' + String(p && p.seedId) + ':' + Math.round(this.time * 1000));
    emitPinAnchorFired(this, p, seed, state);
  }

  pinLanding(p, locked) {
    const seed = hashString('pinland:' + String(p && p.seedId) + ':' + Math.round(this.time * 1000));
    emitPinAnchorLanding(this, p, locked, seed);
  }

  pinEnded(seedId) {
    const pin = this.pin;
    if (seedId != null && seedId !== pin?.seedId) return;
    this.pin = null;
    if (pin) this.releasePowerLight(`pin:${pin.seedId}`);
  }

  _sustainPin(state) {
    const pin = this.pin;
    if (!pin) return;
    const ent = powerBody(state, pin.seedId, _powerDrawn);
    if (ent && pin.generation != null && ent.generation !== pin.generation) return this.pinEnded();
    if (ent) {
      pin.generation ??= ent.generation;
      const local = this._toLocal(ent.pos.x, ent.pos.z);
      pin.x = local.x; pin.y = ent.pos.y || 0; pin.z = local.z;
      pin.worldX = ent.pos.x; pin.worldZ = ent.pos.z;
    }
    if (pin.phase === 'held') sustainPinAnchor(this, pin);
    if (worldNowFor(state) >= pin.expireAt || this.time - pin.born > 60) this.pinEnded();
  }

  /** Fitted bow, captured hull contacts and the two open tips of the live cone. */
  _sustainPlow(state) {
    sustainPlowPower(this, state, hashString);
  }

  /** Plow launch: committed axial stroke followed by body wakes. */
  plowLaunched(p, state) {
    this.reduced = reducedFlags(state);
    emitPlowLaunchedPower(this, p, state);
  }

  /** Energised (launched) bodies burn a sculpted directional wake for as long as the sim says they are live. */
  _energisedTrails(state) {
    sustainEnergisedTrails(this, state);
  }

  /**
   * GUNS — each family looks the way it plays.
   *   hose   a constant fizz: tiny hot muzzle pips and pin-prick impact sparks, no rings, no
   *          lights of its own — the stream (tracers) is the gun, not any one round.
   *   pew    a crisp bolt: a small muzzle bloom, a handful of sparks and a chip on impact.
   *   thump  the wallop: a muzzle blast ring and recoil smoke at the ship; on impact a hot
   *          shock ring, a spark fan, tumbling chips, a puff, a light spike and a refraction punch.
   *   needle a long white spray along the shot line at the hit.
   *   burn   metal goes orange then white: a hot glow and dripping embers where it cuts.
   *   boom   ordnance: a small blast (the Bomb's grammar at half size).
   * Budget: hose <= 6 particles per round, thump <= 60 per hit, one light per thump hit only.
   */
  gunMuzzle(family, x0, z0, angle, isPlayer, y = 0) {
    const { x, z } = this._toLocal(x0, z0);
    const t = this.time;
    const ca = Math.cos(angle); const sa = Math.sin(angle);
    const seed = (this.stats.particles * 2654435761) >>> 0;
    if (family === 'thump') {
      this._spark(x, y + 2.4, z, ca * 40, 0, sa * 40, t, 0.08, 14, 22, 4, 0, 9, 7.5, 5, 3, 1.6, 0.6, SPARK_SHAPE.GLOW, SPARK_ADD);
      for (let i = 0; i < 14; i++) {
        const a = angle + (unit(seed, 10 + i) - 0.5) * 0.9;
        const v = 220 + 260 * unit(seed, 30 + i);
        this._spark(x, y + 2.2, z, Math.cos(a) * v, 0, Math.sin(a) * v, t, 0.14 + 0.1 * unit(seed, 50 + i), 1.4, 0.4, 6, 0.03, 7, 5.5, 3.5, 2.2, 0.7, 0.15, SPARK_SHAPE.STREAK, SPARK_ADD);
      }
      for (let i = 0; i < 3; i++) {
        const a = angle + Math.PI + (unit(seed, 70 + i) - 0.5) * 1.4;
        this._spark(x, y + 1.8, z, Math.cos(a) * 30, 0, Math.sin(a) * 30, t, 0.6, 4, 11, 2, 0, 0.42, 0.4, 0.38, 0.3, 0.29, 0.28, SPARK_SHAPE.PUFF, 0.65);
      }
      return;
    }
    if (family === 'hose') {
      if (!isPlayer && unit(seed, 3) > 0.5) return; // NPC hoses fizz at half rate
      this._spark(x, y + 2.2, z, ca * 60, 0, sa * 60, t, 0.05, 3.2, 4.5, 6, 0, 6, 5, 3, 3, 1.5, 0.5, SPARK_SHAPE.GLOW, SPARK_ADD);
      const a = angle + (unit(seed, 5) - 0.5) * 0.5;
      this._spark(x, y + 2, z, Math.cos(a) * 260, 0, Math.sin(a) * 260, t, 0.08, 0.9, 0.3, 6, 0.025, 6, 5, 3, 2, 0.8, 0.2, SPARK_SHAPE.STREAK, SPARK_ADD);
      return;
    }
    if (family === 'pew' || family === 'needle') {
      this._spark(x, y + 2.2, z, ca * 40, 0, sa * 40, t, 0.06, 5, 8, 5, 0, 4, 6, 8, 1.5, 2.5, 4, SPARK_SHAPE.GLOW, SPARK_ADD);
    }
  }

  gunImpact(family, x0, z0, nx, nz, hitShield, heavy, targetId = null, weaponId = null) {
    if (weaponId && this._signatureImpact(weaponId, x0, z0, nx, nz, hitShield, targetId)) return;
    const { x, z } = this._toLocal(x0, z0);
    const t = this.time;
    const seed = (this.stats.particles * 2246822519 + 7) >>> 0;
    const base = Math.atan2(nz, nx);
    const shield = !!hitShield;
    // A hit reads at a fixed minimum ON-SCREEN size: a 30-pixel wasp's hit is as legible as a
    // bruiser's (world size per pixel from the camera, so it holds at every zoom).
    const wpp = this.host.wuPerPx ? this.host.wuPerPx(x, z) : 0;
    const fMin = 14 * wpp; const sMin = 2.4 * wpp;
    const hot = shield ? [2.2, 4.5, 6] : [7, 5.5, 3.4];
    const cool = shield ? [0.6, 1.4, 2.4] : [2.2, 0.6, 0.12];
    if (family === 'hose') {
      this._spark(x, 2.4, z, 0, 0, 0, t, 0.06, Math.max(4, fMin * 0.6), Math.max(6, fMin * 0.8), 0, 0, hot[0], hot[1], hot[2], cool[0], cool[1], cool[2], SPARK_SHAPE.GLOW, SPARK_ADD);
      for (let i = 0; i < 3; i++) {
        const a = base + (unit(seed, i) - 0.5) * 2.2;
        const v = 120 + 180 * unit(seed, 10 + i);
        this._spark(x, 2.2, z, Math.cos(a) * v, 0, Math.sin(a) * v, t, 0.12 + 0.08 * unit(seed, 20 + i), Math.max(0.9, sMin), 0.3, 6, 0.025, hot[0], hot[1], hot[2], cool[0], cool[1], cool[2], SPARK_SHAPE.STREAK, SPARK_ADD);
      }
      return;
    }
    if (family === 'thump' || heavy) {
      // The cannon's wallop: a tight punch flash, directional spark fan, hard chunks, and low smoke
      // (no shock rings — owner 2026-11-23).
      if (!shield) {
        for (let i = 0; i < 2; i++) {
          const a = base + (unit(seed, 170 + i) - 0.5) * 1.6;
          this._spark(x, -0.9, z, Math.cos(a) * 32, 0, Math.sin(a) * 32, t + 0.04, 0.52, 4, 10, 1.8, 0, 0.28, 0.25, 0.23, 0.18, 0.17, 0.16, SPARK_SHAPE.PUFF, 0.65);
        }
      }
      this._spark(x, 0.2, z, 0, 0, 0, t, 0.08, 12, 18, 0, 0, 8.5, 7.0, 4.8, 2.4, 1.0, 0.3, SPARK_SHAPE.GLOW, SPARK_ADD);
      if (targetId != null) this.trails.set(targetId, { from: t, until: t + 0.9, r: 5, g: 3.4, b: 1.6 });
      if (this.host.distortion && !this.reduced.motion) this.host.distortion({ x, y: 1, z, radius: 38, strength: 1.0, life: 0.15 });
      for (let i = 0; i < 28; i++) {
        const a = base + (unit(seed, 40 + i) - 0.5) * 2.6;
        const v = 260 + 520 * unit(seed, 70 + i);
        this._spark(x, 1.4, z, Math.cos(a) * v, 0, Math.sin(a) * v, t, 0.22 + 0.22 * unit(seed, 100 + i), 1.8, 0.55, 4.5, 0.04, hot[0], hot[1], hot[2], cool[0], cool[1], cool[2], SPARK_SHAPE.STREAK, SPARK_ADD);
      }
      if (!shield) {
        for (let i = 0; i < 8; i++) {
          const a = base + (unit(seed, 140 + i) - 0.5) * 2.0;
          const v = 140 + 220 * unit(seed, 150 + i);
          this._spark(x, 1.4, z, Math.cos(a) * v, 0, Math.sin(a) * v, t, 0.65 + 0.35 * unit(seed, 160 + i), 2.0, 1.4, 1.6, 0.004, 3, 1.5, 0.6, 0.35, 0.3, 0.28, SPARK_SHAPE.CHIP, 0.55);
        }
      }
      return;
    }
    if (family === 'needle') {
      for (let i = 0; i < 10; i++) {
        const a = base + Math.PI + (unit(seed, i) - 0.5) * 0.35;
        const v = 300 + 400 * unit(seed, 20 + i);
        this._spark(x, 2.4, z, Math.cos(a) * v, 0, Math.sin(a) * v, t, 0.2, 1.2, 0.4, 5, 0.04, 9, 9, 10, 2, 2.6, 4, SPARK_SHAPE.STREAK, SPARK_ADD);
      }
      this._spark(x, 2.6, z, 0, 0, 0, t, 0.08, 10, 14, 0, 0, 9, 9, 10, 3, 3, 4, SPARK_SHAPE.GLOW, SPARK_ADD);
      return;
    }
    if (family === 'burn') {
      this._spark(x, 2.4, z, 0, 0, 0, t, 0.12, 8, 9, 0, 0, 9, 6, 2.5, 4, 1.4, 0.3, SPARK_SHAPE.GLOW, SPARK_ADD);
      for (let i = 0; i < 3; i++) {
        const a = unit(seed, i) * TAU;
        this._spark(x, 2.2, z, Math.cos(a) * 25, 0, Math.sin(a) * 25, t, 0.5 + 0.3 * unit(seed, 10 + i), 1.1, 0.6, 1.5, 0.01, 6, 3, 0.8, 1.5, 0.3, 0.05, SPARK_SHAPE.GRAIN, SPARK_ADD);
      }
      return;
    }
    if (family === 'boom') { this.bomb(x0, z0, 18, 'boom:' + seed, { cast: false }); return; }
    // pew and anything unlisted: a crisp small hit.
    this._spark(x, 2.4, z, 0, 0, 0, t, 0.08, Math.max(8, fMin), Math.max(12, fMin * 1.3), 0, 0, hot[0], hot[1], hot[2], cool[0], cool[1], cool[2], SPARK_SHAPE.GLOW, SPARK_ADD);
    for (let i = 0; i < 7; i++) {
      const a = base + (unit(seed, i) - 0.5) * 2.2;
      const v = 150 + 250 * unit(seed, 10 + i);
      this._spark(x, 2.2, z, Math.cos(a) * v, 0, Math.sin(a) * v, t, 0.16 + 0.12 * unit(seed, 20 + i), Math.max(1.1, sMin), 0.35, 5, 0.03, hot[0], hot[1], hot[2], cool[0], cool[1], cool[2], SPARK_SHAPE.STREAK, SPARK_ADD);
    }
    if (!shield) this._spark(x, 2.3, z, Math.cos(base) * 90, 0, Math.sin(base) * 90, t, 0.6, 1.8, 1.4, 1.8, 0.004, 3, 1.5, 0.6, 0.35, 0.3, 0.28, SPARK_SHAPE.CHIP, 0.55);
  }

  /**
   * PIN on a body — a stake bolt flies from the hull to the body, nails it to a point in space,
   * and a taut glowing cable holds it there while it strains; release snaps the cable.
   *   cast   muzzle flash at the ship; a hot bolt travels the real path at its real speed.
   *   staked landing flash at the body and at the stake point; the cable appears taut.
   *   held   the cable is redrawn every frame from the body to the stake point; it brightens and
   *          shivers as the body strains away from the point.
   *   free   the cable snaps with a spray of sparks at both ends.
   */
  stakeCast(p, state) {
    this.reduced = reducedFlags(state);
    emitPinStakeCast(this, p, state);
  }

  staked(p, state) {
    if (p?.targetGeneration != null && powerBody(state, p.targetId, _powerDrawn)?.generation !== p.targetGeneration) return;
    const seed = hashString('stake:' + String(p && p.targetId) + ':' + Math.round(this.time * 1000));
    emitPinStaked(this, p, state, seed);
  }

  stakeReleased(p, state) {
    if (p?.targetGeneration != null && this.activeStakes.get(p.targetId)?.generation !== p.targetGeneration) return;
    const seed = hashString('unstake:' + String(p && p.targetId) + ':' + Math.round(this.time * 1000));
    emitPinStakeReleased(this, p, state, seed);
  }

  _sustainStakes(state) {
    sustainPinStakes(this, state);
  }

  // The shader owns the hot face. Only displaced or arriving matter is emitted here.
  miningContact(gx, gz, nx, nz, verb, seed, gain, velocity, height = 2, load = 0, sustained = false) {
    const { x, z } = this._toLocal(gx, gz);
    const vx = velocity?.x || 0, vz = velocity?.z || 0;
    if (verb === 'transfer' || verb === 'repair') {
      // A transfer terminates along the feed axis. Repair stitches two opposing
      // shoulders into the seam. Neither operation tears chips off the receiver.
      const feed = verb === 'transfer';
      for (let side = -1; side <= 1; side += 2) {
        const dx = feed ? nx * 9 - nz * side * 1.4 : -nz * side * 6;
        const dz = feed ? nz * 9 + nx * side * 1.4 : nx * side * 6;
        this._spark(x + dx, height, z + dz, vx - dx / 0.12, 0, vz - dz / 0.12,
          this.time, 0.12, feed ? 1.3 : 0.8, 0.32, 0, 0.032,
          0.6 * gain, 2.6 * gain, (feed ? 4 : 1.7) * gain,
          0.5 * gain, gain, gain, SPARK_SHAPE.STREAK, SPARK_ADD);
      }
      return;
    }
    const cut = verb === 'cut';
    const base = Math.atan2(nz, nx);
    for (let i = 0; i < (cut || !sustained ? 4 : load > 0 ? 3 : 2); i++) {
      const jitter = unit(seed, i) - 0.5;
      const a = base + (cut ? (i % 2 ? 1 : -1) * 1.22 + jitter * 0.4 : jitter * 1.5);
      const speed = (cut ? 84 : 37 + load * 30) + 67 * unit(seed, i + 10);
      this._spark(x, height, z, vx + Math.cos(a) * speed, 0, vz + Math.sin(a) * speed,
        this.time, cut ? 0.17 : 0.125, 1.1, 0.35, 5, 0.04,
        (cut ? 5 : 2.8) * gain, 2.6 * gain, (cut ? 0.7 : 2.3) * gain,
        gain, 0.4 * gain, 0.12 * gain, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
    if (!cut) {
      const a = base + (unit(seed, 20) - 0.5) * 1.2;
      this._spark(x, height, z, vx + Math.cos(a) * 60, 0, vz + Math.sin(a) * 60, this.time,
        0.47, 1.5, 1.12, 1.6, 0.004, 0.55, 0.45, 0.38, 0.3, 0.27, 0.25, SPARK_SHAPE.CHIP, 0.8);
    }
  }

  _runSchedule() {
    const q = this.sched;
    if (!q.length) return;
    let w = 0;
    for (let i = 0; i < q.length; i++) {
      const it = q[i];
      if (it.at <= this.time) { if (this.host.distortion) this.host.distortion(it); }
      else q[w++] = it;
    }
    q.length = w;
  }

  /** Bodies a power launched leave a short hot trail, so the eye follows the bodies. */
  _bodyTrails(state) {
    if (!this.trails.size) return;
    const ents = state && state.entities;
    const t = this.time;
    for (const [id, tr] of this.trails) {
      if (t > tr.until) { this.trails.delete(id); continue; }
      if (t < tr.from || this.reduced.motion) continue;
      const e = ents && ents.get ? ents.get(id) : null;
      if (!e || !e.pos || e.alive === false) { this.trails.delete(id); continue; }
      const l = this._toLocal(e.pos.x, e.pos.z);
      const k = 1 - (t - tr.from) / Math.max(0.01, tr.until - tr.from);
      const rad = Number.isFinite(e.radius) ? e.radius : 6;
      this._spark(l.x, 1.8, l.z, 0, 0, 0, t, 0.28, rad * 0.7, rad * 0.25, 0, 0, tr.r * (0.5 + k), tr.g * (0.5 + k), tr.b * (0.5 + k), tr.r * 0.3, tr.g * 0.2, tr.b * 0.1, SPARK_SHAPE.GLOW, SPARK_ADD);
    }
  }

  /**
   * ENEMY TELLS (ruling R19): each job's wind-up is a picture the player learns.
   *   burst     a dive line: a bright dashed lane from the dart along its nose, growing to the
   *             strike over the wind-up; a fuse glow on the dart.
   *   reach     a charge-up line on the floor from the sniper to its target, thin and dim at first,
   *             brightening and tightening until it fires.
   *   seize     a cable reaching from the grappler toward the hull, extending over the wind-up.
   *   Hull lights and the warning voice come from the same ENEMY_TELLS row (one per ship kind). All use the
   *   existing streak/glow batch, at most two lights per active wind-up.
   */
  telegraph(p, state) {
    if (!p || p.entityId == null) return;
    const now = state && Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0;
    const exact = isRequiredDoctrineDangerTell(p, state?.playerId);
    if (exact && doctrineTellPresentationTick(state, p) > p.tick + p.durationTicks) return;
    const e = exact ? resolveDoctrineDangerTellSource(state, p, drawnBody(state, p.entityId, _tellDrawn))
      : drawnBody(state, p.entityId, _tellDrawn, p.sourceGeneration);
    if (!e || !e.pos) return;
    const d = e.data || {};
    const job = (exact && p.sourceCombatJob) || enemyTellJobFor(d)
      || (exact ? enemyJobFor(p.sourceEnemyTypeId)?.job : null);
    const wasp = p.waspWing != null;
    if (wasp && (e.alive === false || (p.sourceGeneration != null && p.sourceGeneration !== e.occupantGeneration))) return;
    const dur = Math.max(0.25, Math.min(4, (Number(p.durationTicks) || 60) / 60));
    const tells = this.tells || (this.tells = new Map());
    const key = exact ? JSON.stringify([e.id, p.sourceGeneration]) : e.id;
    const prior = tells.get(key);
    if (prior?.lineFuse || (!exact && p.kind === 'detonator_fuse'
      && tells.get(JSON.stringify([e.id, e.occupantGeneration]))?.lineFuse)) return;
    const prev = prior?.generation === e.occupantGeneration && prior?.phase === p.phase ? prior : null;
    if (!prev && tells.size > 16) { const first = tells.keys().next().value; tells.delete(first); }
    const shouldBurst = !prev || (this.time - prev.lastBurst) >= 0.38;
    const seed = prev ? prev.seed : hashString('tell:' + e.id + ':' + Math.round(now * 60));
    const tell = ENEMY_TELLS[enemyTellKey(p.kind, d, job)] || null;
    tells.set(key, {
      id: e.id,
      generation: e.occupantGeneration,
      wasp, committed: false,
      targetId: p.targetId,
      targetGeneration: p.targetGeneration ?? state.entities?.get?.(p.targetId)?.occupantGeneration,
      job,
      signal: tell,
      phase: p.phase || null,
      born: prev ? prev.born : this.time,
      until: this.time + dur,
      exact: exact ? p : null,
      dur,
      lastBurst: shouldBurst ? this.time : prev.lastBurst,
      line: p.attackLine || null,
      seed,
    });
    if (!shouldBurst || (tell && p.phase !== 'incoming_mass'
      && (p.kind === 'engine_flare' || tell !== ENEMY_TELLS[job]))) return;
    // Start of a tell: a directional glint and streak sparks along the threat axis (no rings —
    // owner 2026-11-23). Throttled per entity so continuous incoming_mass ticks never stack.
    const l = this._toLocal(e.pos.x, e.pos.z);
    const c = TELL_COLORS[job] || TELL_COLORS.default;
    const rad = Number.isFinite(e.radius) ? e.radius : 8;
    const vx = Number.isFinite(e.vel && e.vel.x) ? e.vel.x : 0;
    const vz = Number.isFinite(e.vel && e.vel.z) ? e.vel.z : 0;
    const spd = Math.hypot(vx, vz);
    const axis = spd > 4 ? Math.atan2(vz, vx) : (Number.isFinite(e.rot) ? e.rot : 0);
    const gx = l.x + Math.cos(axis) * rad * 0.7;
    const gz = l.z + Math.sin(axis) * rad * 0.7;
    const y = e.pos.y ?? 0;
    this._spark(gx, y + 2.2, gz, 0, 0, 0, this.time, 0.16, Math.min(18, rad * 0.9), Math.min(26, rad * 1.3), 0, 0,
      c[0] * 1.2, c[1] * 1.2, c[2] * 1.2, c[0] * 0.3, c[1] * 0.3, c[2] * 0.3, SPARK_SHAPE.GLOW, SPARK_ADD);
    for (let i = 0; i < 6; i++) {
      const a = axis + (unit(seed, i + ((this.time * 10) | 0)) - 0.5) * 0.9;
      const v = 90 + 130 * unit(seed, 20 + i);
      this._spark(gx, y + 2.0, gz, Math.cos(a) * v, 0, Math.sin(a) * v, this.time, 0.22, 1.3, 0.4, 4.5, 0.04,
        c[0], c[1], c[2], c[0] * 0.25, c[1] * 0.25, c[2] * 0.25, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
  }

  lineDartFuse(p) {
    if (p?.sourceGeneration == null) return;
    const tells = this.tells || (this.tells = new Map());
    const key = JSON.stringify([p.entityId, p.sourceGeneration]);
    const prior = tells.get(key);
    if (!prior && tells.size >= 17) tells.delete(tells.keys().next().value);
    // The Line owns this life until contact. A late breakaway belongs to the abandoned dive.
    tells.delete(p.entityId);
    tells.set(key, { id: p.entityId, generation: p.sourceGeneration, lineFuse: true,
      job: 'burst', signal: ENEMY_TELLS.burst, until: Infinity });
  }

  spendDartFuse(p) {
    if (p?.occupantGeneration == null) return;
    this.tells?.delete(JSON.stringify([p.entityId, p.occupantGeneration]));
    if (this.tells?.get(p.entityId)?.generation === p.occupantGeneration) this.tells.delete(p.entityId);
  }

  endDoctrineTell(event) {
    if (event.waspWing != null) {
      const tell = this.tells?.get(event.entityId);
      if (!tell?.wasp || tell.generation !== event.sourceGeneration) return;
      if (event.fireWindow || event.phase === 'strike') {
        tell.committed = true;
        tell.until = this.time + 0.6;
      } else if (event.phase === 'extend' || event.phase === 'ingress') this.tells.delete(event.entityId);
      return;
    }
    const key = JSON.stringify([event.entityId, event.sourceGeneration]);
    const tell = this.tells?.get(key);
    if (tell?.exact && doctrineDangerTellEnds(tell.exact, event)) this.tells.delete(key);
  }

  // Three held arcs, all in the force-sheet draw. Leave a gap between
  // strokes even at reduced motion so this can't read as a shield.
  screenPhase(p, state) {
    const { entityId: id, sourceGeneration, screenPost: post } = p;
    if (!post || id == null || p.targetId !== state.playerId) return;
    const posts = this._screenPosts ||= new Map();
    const prior = posts.get(id);
    if (p.phase === 'screen_hold') {
      if (state.tick >= p.tick + 120 || (!prior && posts.size >= 8)) return;
      posts.set(id, { ...post, sourceGeneration, angle: Math.atan2(post.nz, post.nx),
        born: prior?.born, end: p.tick + 120 });
    } else if (prior && prior.sourceGeneration === sourceGeneration) {
      if (p.phase === 'screen_broken') this._cutScreen(id);
      else if (p.phase === 'screen_release') prior.end = p.tick;
    }
  }

  _cutScreen(id) {
    this._screenPosts.delete(id);
  }

  _sustainScreenPosts(state) {
    if (!this._screenPosts?.size) return;
    for (const [id, post] of this._screenPosts) {
      const e = state.entities.get(id);
      const scale = 1 - Math.max(0, state.tick - post.end) / 10;
      if (!e || e.alive === false || e.occupantGeneration !== post.sourceGeneration || scale <= 0) {
        this._cutScreen(id);
        continue;
      }
      post.born ??= this.time;
      const local = this._toLocal(post.x, post.z);
      // Held arcs at the screen's true reach, fading in over a sixth of a second.
      const alpha = 0.9 * scale * Math.min(1, Math.max(0, this.time - post.born) * 6);
      const span = 0.59 * scale;
      for (let i = 0; i < 3; i++) {
        const start = post.angle + (i - 1) * 0.82 * scale - span / 2;
        emitSustainedSheet(this, local.x, 1.2, local.z, start, 28, span, 2.2, 0, 0, 0,
          3, 1.15, 0.65, SHEET_KIND.BOUNDARY_ARC, 3, 1.15, 0.65, 0, alpha, 0, 0, 0);
      }
    }
  }

  _sustainTells(state) {
    const tells = this.tells;
    if (!tells || !tells.size) return;
    const t = this.time;
    for (const [id, tl] of tells) {
      const exact = tl.exact;
      const cueTick = exact ? doctrineTellPresentationTick(state, exact) : null;
      if (exact ? cueTick > exact.tick + exact.durationTicks : t > tl.until) { tells.delete(id); continue; }
      const e = exact ? resolveDoctrineDangerTellSource(state, exact, drawnBody(state, tl.id, _tellUpdateDrawn))
        : drawnBody(state, tl.id ?? id, _tellUpdateDrawn, tl.generation);
      if (!e || !e.pos || e.alive === false || (!exact && tl.generation !== e.occupantGeneration)) {
        tells.delete(id);
        continue;
      }
      const a = this._toLocal(e.pos.x, e.pos.z); const ax = a.x; const az = a.z;
      if (tl.lineFuse) {
        emitHullTell(this, tl.signal, e, ax, az, 1, 0, TELL_COLORS.burst);
        continue;
      }
      const k = exact ? Math.min(1, Math.max(0, (cueTick - exact.tick) / exact.durationTicks))
        : Math.min(1, (t - tl.born) / tl.dur); // 0 -> 1 over the wind-up
      const c = TELL_COLORS[tl.job] || TELL_COLORS.default;
      const lane = tl.signal?.lane || tl.job;
      if (tl.wasp) emitWaspBackbeat(this, e, ax, az, k, tl.committed, c);
      if (tl.signal && tl.phase !== 'incoming_mass') {
        emitHullTell(this, tl.signal, e, ax, az, k, tl.dur, c);
        if (lane !== 'burst' && lane !== 'reach' && lane !== 'seize') continue;
      }
      let sx = ax, sz = az, bx = ax, bz = az;
      let sy = (e.pos.y ?? 0) + 1.8, by = sy;
      if (tl.line?.to) {
        // Fixed strips stay on the deck. A moving hull cannot drag either
        // end sideways after the attack has committed to a strip of space.
        if (tl.line.follow === 'fixed') {
          const start = this._toLocal(tl.line.x, tl.line.z);
          sx = start.x; sz = start.z; sy = by = 1.8;
        }
        const b = this._toLocal(tl.line.to.x, tl.line.to.z);
        bx = b.x; bz = b.z;
      }
      // Only a tracking lane follows the target. Both ends use the same display sample,
      // and a replacement in this slot cannot inherit a pending hook or charge.
      else if (tl.targetId != null && (lane === 'reach' || lane === 'seize' || (lane === 'burst' && !Number.isFinite(e.rot)))) {
        const generation = exact?.targetGeneration ?? tl.targetGeneration;
        const target = drawnBody(state, tl.targetId, _tellTargetDrawn, generation);
        if (target && (generation == null || target.occupantGeneration === generation)) {
          const b = this._toLocal(target.pos.x, target.pos.z); bx = b.x; bz = b.z;
          by = (target.pos.y ?? 0) + 1.8;
        } else if (exact) {
          const b = this._toLocal(exact.targetX, exact.targetZ); bx = b.x; bz = b.z;
          by = (exact.targetY ?? 0) + 1.8;
        }
      }
      const len0 = Math.hypot(bx - sx, bz - sz);
      if (tl.phase === 'incoming_mass') {
        // Thrown rock / fast mass heading at the player: leading-edge glint + short slipstream
        // line along its real velocity vector, never concentric warning circles.
        const vx = Number.isFinite(e.vel && e.vel.x) ? e.vel.x : 0;
        const vz = Number.isFinite(e.vel && e.vel.z) ? e.vel.z : 0;
        const spd = Math.hypot(vx, vz);
        if (spd > 6) {
          const ux = vx / spd; const uz = vz / spd;
          const rad = Number.isFinite(e.radius) ? e.radius : 12;
          emitTellLight(this, (e.pos.y ?? 0) + 2.2, ax + ux * rad * 0.85, az + uz * rad * 0.85,
            Math.min(16, rad * 0.55), 1.1, c);
        }
      } else if (lane === 'burst') {
        // Dive lane along the nose, reaching further as the fuse burns.
        const h = Number.isFinite(e.rot) ? e.rot : Math.atan2(bz - az, bx - ax);
        const L = 60 + 220 * k;
        this._lane(ax, az, ax + Math.cos(h) * L, az + Math.sin(h) * L, c, 0.5 + 0.8 * k, true, t, 1.1, sy);
      } else if (lane === 'reach' && len0 > 4) {
        // Dim and wide early, bright and thin just before the shot.
        this._lane(sx, sz, bx, bz, c, 0.25 + 1.2 * k * k, false, t, 1.6 - 0.9 * k, sy, by);
      } else if (lane === 'seize' && len0 > 4) {
        const f = Math.min(1, 0.2 + k);
        this._lane(sx, sz, sx + (bx - sx) * f, sz + (bz - sz) * f, c, 0.6 + 0.6 * k, true, t, 1.1, sy, sy + (by - sy) * f);
      } else if (!tl.signal) {
        const h = Number.isFinite(e.rot) ? e.rot : 0;
        emitTellLight(this, (e.pos.y ?? 0) + 2, ax - Math.cos(h) * 8, az - Math.sin(h) * 8, 5 + 3 * k, 1, c);
      }
    }
  }

  /** A lane of light between two points, redrawn per frame (dashed = moving dashes toward b). */
  _lane(ax, az, bx, bz, c, gain, dashed, t, width = 1.1, ay = 1.8, by = ay) {
    const len = Math.hypot(bx - ax, bz - az);
    if (!(len > 1)) return;
    const ux = (bx - ax) / len, uy = (by - ay) / len, uz = (bz - az) / len;
    const n = Math.max(4, Math.min(20, Math.round(len / 14)));
    const scroll = dashed && !this.reduced?.motion && !this.reduced?.flash ? (t * 3) % 1 : 0.5;
    const pixel = this.host?.wuPerPx?.(ax, az) || 0;
    width = Math.max(width, Math.min(2.6, pixel * 2.5));
    // Keep the weapon brighter than its path, especially along an end-on run.
    gain *= 0.46;
    const segLen = len / n * (dashed ? 0.55 : 1);
    for (let i = 0; i < n; i++) {
      const f = (i + scroll) / n;
      const span = Math.min(segLen, 2 * len * Math.min(f, 1 - f));
      this._spark(ax + (bx - ax) * f, ay + (by - ay) * f, az + (bz - az) * f,
        ux * 4, uy * 4, uz * 4, t, 0.05, width, width, SPARK_HELD, span / 4,
        c[0] * gain, c[1] * gain, c[2] * gain, c[0] * gain, c[1] * gain, c[2] * gain, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
  }

  /**
   * Signature hits for guns that must not share the autocannon's look (combat lead's list):
   * bank stream = gold thread that ricochets; disc / glaive = a spinning edge biting in;
   * singularity mortar = a pull, then a pop; debris orbit = hard chunks; flamethrower =
   * rolling thermal licks; tumbler = a spin read.
   * Grammar is read from the canonical identity table (src/data/vfxProfiles.js) — no id substrings.
   * Returns true when the weapon has its own grammar.
   */
  _signatureImpact(weaponId, x0, z0, nx, nz, hitShield, targetId) {
    const kind = weaponImpactGrammarFor(weaponId);
    if (!kind) return false;
    const { x, z } = this._toLocal(x0, z0);
    const t = this.time;
    const seed = (this.stats.particles * 2654435761 + 13) >>> 0;
    const base = Math.atan2(nz, nx);
    if (kind === 'stream') {
      // Gold thread: a bright gold pip, and the ricochet - a streak leaving along the reflection.
      this._spark(x, 2.4, z, 0, 0, 0, t, 0.07, 6, 8, 0, 0, 7, 5, 1.6, 3, 1.6, 0.3, SPARK_SHAPE.GLOW, SPARK_ADD);
      const out = base + (unit(seed, 1) - 0.5) * 0.9;
      this._spark(x, 2.2, z, Math.cos(out) * 420, 0, Math.sin(out) * 420, t, 0.16, 1.6, 0.6, 2, 0.05, 8, 6, 2, 3, 1.6, 0.3, SPARK_SHAPE.STREAK, SPARK_ADD);
      for (let i = 0; i < 2; i++) { const a = base + (unit(seed, 2 + i) - 0.5) * 2; this._spark(x, 2.2, z, Math.cos(a) * 200, 0, Math.sin(a) * 200, t, 0.12, 1, 0.3, 6, 0.03, 7, 5, 1.5, 2, 1, 0.2, SPARK_SHAPE.STREAK, SPARK_ADD); }
      return true;
    }
    if (kind === 'blade') {
      // A spinning edge biting in: a crisp tangential slash streak and spark fan (no arc ring).
      const tang = base + Math.PI * 0.5;
      this._spark(x, 2.0, z, Math.cos(tang) * 180, 0, Math.sin(tang) * 180, t, 0.16, 2.2, 0.5, 4, 0.08,
        5, 7.5, 9, 1.5, 2.5, 3, SPARK_SHAPE.STREAK, SPARK_ADD);
      for (let i = 0; i < 14; i++) {
        const side = i % 2 ? 1 : -1;
        const a = base + side * (1.2 + 0.5 * unit(seed, 10 + i));
        const v = 220 + 260 * unit(seed, 30 + i);
        this._spark(x, 2.2, z, Math.cos(a) * v, 0, Math.sin(a) * v, t, 0.22, 1.4, 0.4, 5, 0.04, 6, 8, 9, 1.5, 2.5, 3, SPARK_SHAPE.STREAK, SPARK_ADD);
      }
      return true;
    }
    if (kind === 'mortar') {
      // The singularity shell: inward spiral motes drain toward the point, then it pops (no rings).
      this._pullMotes(x, z, 70, seed, 0, 38, t);
      this.sched.push({ at: t + 0.3, x, y: 1, z, radius: 40, strength: 1, life: 0.12 });
      this._mortarPops = this._mortarPops || [];
      this._mortarPops.push({ at: t + 0.32, gx: x0, gz: z0 });
      return true;
    }
    if (kind === 'debris') {
      this._spark(x, 2.4, z, 0, 0, 0, t, 0.08, 10, 14, 0, 0, 7, 5.5, 3.5, 2, 1, 0.3, SPARK_SHAPE.GLOW, SPARK_ADD);
      for (let i = 0; i < 6; i++) { const a = base + (unit(seed, i) - 0.5) * 2.2; const v = 120 + 180 * unit(seed, 10 + i); this._spark(x, 2.3, z, Math.cos(a) * v, 0, Math.sin(a) * v, t, 0.8, 2.6, 2, 1.6, 0.005, 3.5, 1.8, 0.7, 0.4, 0.34, 0.3, SPARK_SHAPE.CHIP, 0.6); }
      return true;
    }
    if (kind === 'flame') {
      // Close-range torch contact: broad rolling amber-crimson tongues clinging to the hit point.
      this._spark(x, 2.2, z, 0, 0, 0, t, 0.18, 8, 14, 0, 0, 6.5, 3.2, 0.8, 2.4, 0.6, 0.12, SPARK_SHAPE.GLOW, SPARK_ADD);
      for (let i = 0; i < 8; i++) {
        const a = base + (unit(seed, i) - 0.5) * 2.4;
        const v = 55 + 95 * unit(seed, 12 + i);
        this._spark(x, 2.1, z, Math.cos(a) * v, 0, Math.sin(a) * v, t, 0.34, 3.4, 0.9, 3.8, 0.02, 7, 3.4, 0.7, 2.2, 0.5, 0.1, SPARK_SHAPE.STREAK, SPARK_ADD);
      }
      return true;
    }
    // tumbler: zero damage, the body spins end over end - a violet swirl around the hit and a
    // spinning trail on the target.
    for (let i = 0; i < 18; i++) {
      const a = unit(seed, i) * TAU; const r0 = 14 + 10 * unit(seed, 30 + i);
      const p = this.p;
      Object.assign(p, { x: x + Math.cos(a) * r0, y: 2, z: z + Math.sin(a) * r0, vx: 0, vy: 0, vz: 0, birth: t, life: 0.5, size0: 1.6, size1: 0.6, drag: 0, stretch: 0.06,
        r0: 3, g0: 1.6, b0: 6, r1: 1, g1: 0.6, b1: 2.5, shape: SPARK_SHAPE.STREAK, blend: SPARK_ADD, cx: x, cz: z, accel: 0, swirl: 9 });
      this.sparks.emit(p); this.stats.particles++;
    }
    if (targetId != null) this.trails.set(targetId, { from: t, until: t + 1.2, r: 3, g: 1.6, b: 6 });
    return true;
  }

  /** Pilot level up: a warm flash and radial spark burst off the ship (no rings — owner 2026-11-23). */
  levelUp(p, state) {
    const e = p && state && state.entities && state.entities.get ? state.entities.get(p.entityId != null ? p.entityId : state.playerId) : null;
    if (!e || !e.pos) return;
    const { x, z } = this._toLocal(e.pos.x, e.pos.z);
    const t = this.time;
    const rad = Number.isFinite(e.radius) ? e.radius : 10;
    const seed = hashString('lvlup:' + Math.round(t * 1000));
    this._spark(x, -0.8, z, 0, 0, 0, t, 0.14, rad * 1.2, rad * 1.9, 0, 0, 4.5, 3.8, 2.2, 1.4, 1.0, 0.4, SPARK_SHAPE.GLOW, SPARK_ADD);
    const count = this.reduced.motion ? 8 : 16;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + (unit(seed, i) - 0.5) * 0.25;
      const v = 130 + 180 * unit(seed, 30 + i);
      this._spark(x + Math.cos(a) * rad * 0.6, 1.2, z + Math.sin(a) * rad * 0.6, Math.cos(a) * v, 0, Math.sin(a) * v,
        t, 0.32 + 0.16 * unit(seed, 60 + i), 1.6, 0.4, 3.8, 0.045, 5.5, 4.4, 2.2, 1.6, 1.0, 0.3, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
  }

  /** Skill picked: a crisp flash and branch-coloured radial spark burst (no rings). */
  nodeTaken(p, state) {
    const e = p && state && state.entities && state.entities.get ? state.entities.get(p.entityId != null ? p.entityId : state.playerId) : null;
    if (!e || !e.pos) return;
    const hex = BRANCH_HEX[p.branch] || 0xf2b950;
    const big = p.kind === 'capstone' || p.kind === 'evolution';
    const k = big ? 1.8 : 1.3;
    const r = ((hex >> 16) & 255) / 255 * k * 1.6; const g = ((hex >> 8) & 255) / 255 * k * 1.6; const b = (hex & 255) / 255 * k * 1.6;
    const { x, z } = this._toLocal(e.pos.x, e.pos.z);
    const t = this.time;
    const rad = Number.isFinite(e.radius) ? e.radius : 10;
    const seed = hashString('node:' + String(p.branch || '') + ':' + Math.round(t * 1000));
    this._spark(x, -0.8, z, 0, 0, 0, t, big ? 0.14 : 0.10, rad * (big ? 1.3 : 1.0), rad * (big ? 2.0 : 1.5), 0, 0, r * 1.2, g * 1.2, b * 1.2, r * 0.6, g * 0.6, b * 0.6, SPARK_SHAPE.GLOW, SPARK_ADD);
    const count = this.reduced.motion ? 6 : (big ? 14 : 10);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + (unit(seed, i) - 0.5) * 0.3;
      const v = (big ? 150 : 100) + 120 * unit(seed, 30 + i);
      this._spark(x + Math.cos(a) * rad * 0.5, 1.2, z + Math.sin(a) * rad * 0.5, Math.cos(a) * v, 0, Math.sin(a) * v,
        t, big ? 0.32 : 0.24, 1.4, 0.35, 4.0, 0.04, r * 1.3, g * 1.3, b * 1.3, r * 0.35, g * 0.35, b * 0.35, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
  }

  _spark(x, y, z, vx, vy, vz, birth, life, size0, size1, drag, stretch, r0, g0, b0, r1, g1, b1, shape, blend) {
    const p = this.p;
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.birth = birth; p.life = life;
    p.size0 = size0; p.size1 = size1; p.drag = drag; p.stretch = stretch;
    p.r0 = r0; p.g0 = g0; p.b0 = b0; p.r1 = r1; p.g1 = g1; p.b1 = b1; p.shape = shape; p.blend = blend;
    p.cx = 0; p.cz = 0; p.accel = 0; p.swirl = 0;
    this.sparks.emit(p);
    this.stats.particles++;
  }

  /** Sustain live fields with directional flow sparks instead of floor circles (owner 2026-11-23). */
  _sustain(state, player) {
    let overlap = 0;
    const list = state && state.fields && state.fields.active;
    const t = this.time;
    const arenaFlow = this._arenaFlow || (this._arenaFlow = new Map());
    if (Array.isArray(list)) {
      for (let i = 0; i < list.length; i++) {
        const f = list[i];
        if (!f || (f.kind !== 'repulsor' && f.kind !== 'well' && f.kind !== 'seed') || !f.center || !(f.radius > 0)) continue;
        const id = String(f.id);
        const { x, z } = this._toLocal(f.center.x, f.center.z);
        if (player?.pos && overlap < 2) {
          const dx = player.pos.x - f.center.x, dz = player.pos.z - f.center.z;
          const r2 = f.radius * f.radius;
          overlap += Math.max(0, Math.min(1, (1 - (dx * dx + dz * dz) / r2) * 3));
        }
        const echo = this.echoes.get(id);
        if (echo) { echo.x = x; echo.z = z; echo.alive = true; }
        // Arena-planted wells and repulsors read through subtle directional flow streaks inside
        // their zone rather than giant circles across the arena floor.
        const planted = !this.castFields.has(id) && f.kind !== 'seed';
        if (planted && !this.reduced.motion) {
          let flow = arenaFlow.get(id);
          if (!flow) { flow = { next: t, n: 0, seed: hashString('arena:' + id) }; arenaFlow.set(id, flow); }
          if (t >= flow.next) {
            flow.next = t + 0.42;
            flow.n++;
            const R = Math.min(f.radius, 320);
            const y = fieldEmitterHeight(f, state);
            if (f.kind === 'well') {
              this._pullMotes(x, z, R, flow.seed, 10000 + flow.n * 32, 10, t, y);
            } else {
              for (let k = 0; k < 8; k++) {
                const a = unit(flow.seed, 4000 + flow.n * 19 + k) * TAU;
                const rho = 18 + R * 0.72 * unit(flow.seed, 5000 + flow.n * 19 + k);
                const v = 55 + 65 * unit(flow.seed, 6000 + flow.n * 19 + k);
                this._spark(x + Math.cos(a) * rho, y + 1.1, z + Math.sin(a) * rho, Math.cos(a) * v, 0, Math.sin(a) * v,
                  t, 0.55, 1.2, 0.4, 2.0, 0.03, 1.8, 1.2, 0.6, 0.45, 0.25, 0.08, SPARK_SHAPE.STREAK, SPARK_ADD);
              }
            }
          }
        }
      }
    }
    this.sheets.setTraffic(Math.max(overlap - 1, state?.render?.incomingBoltPressure || 0));
    this.stats.boundaries = 0;
    for (const [id, echo] of this.echoes) {
      if (!echo.alive) { if (this.time - echo.born > 0.5) this.echoes.delete(id); continue; }
      echo.alive = false;
      if (this.reduced.motion || this.time < echo.next) continue;
      echo.next = this.time + 0.7;
      echo.n++;
      emitShoveEcho(this, echo, this.time, SHOVE_EASE);
    }
  }

  clear() {
    clearPlowRims(this);
    for (const key of this._powerLights.keys()) this.releasePowerLight(key);
    this.sparks.clear();
    if (this.sheets) this.sheets.clear();
    this.echoes.clear();
    this.wells.clear();
    this._screenPosts?.clear();
    this.tells?.clear();
    this.trails.clear();
    this.castFields.clear();
    this._arenaFlow?.clear();
    this._chargeBlinkNext?.clear();
    this._chargeSeenAt?.clear();
    this._bombBursts?.clear();
    this._chargeHosts?.clear();
    this.activeStakes?.clear();
    this.pinAttempt = null;
    this._plowLaunches?.clear();
    this.sched.length = 0;
    if (this._mortarPops) this._mortarPops.length = 0;
    this.pin = null;
    this.plow = null;
  }

  resetLifecycle() {
    this.clear();
    // The next frame establishes the new world clock. Receipts arriving before
    // that frame already belong to the new world and must survive its first update.
    this.time = 0;
    this.lastSim = null;
  }

  update(dt, state) {
    const sim = state && Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : null;
    if (sim != null && this.lastSim != null) {
      const step = sim - this.lastSim;
      if (step < -1e-4) {
        // New run / restore rewind: retire prior-run explosions so they never cover round 1's spawn.
        this.clear();
        this.time = Math.max(0, sim);
      } else {
        // Age leases and particles by elapsed world time, even across missed render frames.
        this.time += Math.max(0, step);
      }
    } else if (sim == null) this.time += Math.max(0, Math.min(0.1, dt || 0));
    this.lastSim = sim;
    this.reduced = reducedFlags(state);
    // Keep the player ship's silhouette legible even through close-range blasts and soot.
    const player = state && state.playerId != null && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    if (player && player.alive !== false && player.pos && Number.isFinite(player.pos.x) && Number.isFinite(player.pos.z)) {
      const pl = this._toLocal(player.pos.x, player.pos.z);
      const pRad = Math.max(8, Number(player.radius) || 10);
      this.sparks.setPlayer(pl.x, pl.z, pRad);
      this.sheets.setPlayer(pl.x, pl.z, pRad);
    } else {
      this.sparks.setPlayer(0, 0, 0);
      this.sheets.setPlayer(0, 0, 0);
    }
    const budgetActive = isVfxBudgetActive(state);
    this.budgetActive = budgetActive;
    this.sparks.setBudgetActive(budgetActive);
    this.sheets.setBudgetActive(budgetActive);
    this.sparks.time = this.time;
    this.sheets.time = this.time;
    this.sheets.beginSustained();
    // First in the sustained run: the boundary arcs sit under the other sheets, as their own draw did.
    this._sustainScreenPosts(state);
    this._sustain(state, player);
    sustainShovePower(this, state);
    this._sustainWells(state);
    this._sustainPin(state);
    sustainLiveCharges(this, state);
    this._runSchedule();
    if (this._mortarPops && this._mortarPops.length) {
      let w = 0;
      for (let i = 0; i < this._mortarPops.length; i++) { const m = this._mortarPops[i]; if (m.at <= this.time) this.bomb(m.gx, m.gz, 10, 'mortar', { cast: false, light: false }); else this._mortarPops[w++] = m; }
      this._mortarPops.length = w;
    }
    this._sustainTells(state);
    this._bodyTrails(state);
    this._sustainStakes(state);
    this._sustainPlow(state);
    this._energisedTrails(state);
    this._expirePowerLights();
    const a = this.sparks.update(this.time, { reducedFlash: this.reduced.flash, budgetActive });
    const c = this.sheets.update(this.time, { reducedMotion: this.reduced.motion, reducedFlash: this.reduced.flash, budgetActive });
    return a || c;
  }

  reproject(dx, dz) {
    this.sparks.reproject(dx, dz);
    this.sheets.reproject(dx, dz);
    for (const echo of this.echoes.values()) { echo.x += dx; echo.z += dz; }
    for (const w of this.wells.values()) { w.x += dx; w.z += dz; }
    if (this.pin) { this.pin.x += dx; this.pin.z += dz; }
    if (this.plow) { this.plow.x += dx; this.plow.z += dz; }
  }

  inspect() {
    return {
      time: this.time, ...this.stats,
      powerLightCount: this._powerLights.size,
      sparkSlots: this.sparks.highWater,
      sheetSlots: this.sheets.highWater,
      sustainedSheets: this.sheets.sustainedCursor,
      echoes: this.echoes.size,
    };
  }

  dispose() {
    clearPlowRims(this);
    for (const key of this._powerLights.keys()) this.releasePowerLight(key);
    this.sparks.dispose();
    this.sheets.dispose();
    this.echoes.clear();
    this.wells.clear();
    this._chargeBlinkNext?.clear();
    this._chargeSeenAt?.clear();
    this._bombBursts?.clear();
    this._chargeHosts?.clear();
    this.activeStakes?.clear();
    this.pinAttempt = null;
  }
}

/** Precompile specimen: all kit programs (sparks, force sheets) compile behind the loading veil. */
export function createPowerFxPrecompileGroup() {
  const group = new THREE.Group();
  group.name = 'SF_Precompile_VfxKit';
  group.add(createPlowRimPrecompileMesh());
  const fx = new PowerFx(group, {});
  fx.time = 0.0625;
  fx.warm();
  fx.shove(0, 0, 60, 'precompile', null);
  // Exercise the retained grid on both sides of the linear cable draw, and touch
  // the real ribbon geometry as well as its shared shader behind the loading veil.
  const cable = Object.assign(sheetSpec(), {
    x0: -1, y0: 1, z0: 0, p1: 1, p2: 1, p3: 0, birth: fx.time,
    w0: 0.2, w1: 0.2, height: 0, bow: 0, kind: SHEET_KIND.TENSION_CABLE,
  });
  fx.sheets.emitSustained(cable);
  fx.sheets.emitStraightSustained(cable);
  fx.sheets.emitSustained(cable);
  fx.sparks.update(fx.time);
  fx.sheets.update(fx.time);
  fx.sparks.mesh.visible = true;
  fx.sheets.mesh.visible = true;
  return group;
}
