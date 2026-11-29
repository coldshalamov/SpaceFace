// PowerFx — the five powers drawn with the VFX kit (SparkField particles, ShockShell fronts and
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
import { SparkField, sparkSpec, SPARK_SHAPE, SPARK_ADD, SPARK_MATTER } from './sparkField.js';
import { ShockShell, shellSpec, SHELL_MODE } from './shockShell.js';
import { ForceSheetField, sheetSpec, SHEET_KIND } from './forceSheets.js';
import {
  emitBombPower,
  emitPinAnchorFired,
  emitPinAnchorLanding,
  emitPinStakeCast,
  emitPinStaked,
  emitPinStakeReleased,
  emitPlowLaunchedPower,
  emitPullPower,
  emitPullReleaseAfterglow,
  emitPullStreams,
  emitShoveEcho,
  emitShovePower,
  sustainEnergisedTrails,
  sustainLiveCharges,
  sustainPinAnchor,
  sustainPinStakes,
  sustainPlowPower,
} from './powerVisuals.js';
import { isVfxBudgetActive } from '../vfxBudget.js';
import { doctrineDangerTellEnds, doctrineTellPresentationTick, isRequiredDoctrineDangerTell, resolveDoctrineDangerTellSource } from '../../../runtime/requiredCombatOutcomes.js';
import { representativeActorForId } from '../../representativeCombatActors.js';
import { enemyJobFor } from '../../../data/enemyJobs.js';
import { worldNowFor } from '../../worldFrame.js';

// Tell colours: the job palette (minimap CONTACT_JOB_PALETTE), lifted to HDR.
const TELL_COLORS = Object.freeze({
  burst: [3.2, 1.6, 0.45], reach: [2.4, 0.9, 3.2], seize: [3.2, 2.8, 0.8], deny: [1.4, 1.3, 3.2],
  rush: [3.0, 0.8, 0.6], wall: [3.0, 2.1, 1.9], skirmish: [3.0, 1.1, 2.0], source: [3.0, 0.5, 1.2], default: [3.0, 0.9, 0.6],
});

const TAU = Math.PI * 2;
const PLOW_KEYS = Object.freeze(['plow:a', 'plow:b', 'plow:c']);
// Pilot tree branch tints (progression lead).
const BRANCH_HEX = Object.freeze({ gunner: 0xf2b950, bruiser: 0xff6f4a, rigger: 0x4fd3e8, conjurer: 0xb68cff, juggernaut: 0x86d96f, ghost: 0x9fb6dc, trader: 0xe7c873, prospector: 0xdba466, builder: 0x8fc7a8 });
// Arena machinery registers its fields with `planted: true`; a power's deploy receipt does not.
// Reach cards (Wide Bore) grow a power well past any fixed size, so size never decides this.
export const POWER_FIELD_MAX_RADIUS = 220; // legacy export: the boundary-line weight for unknown fields
export const SPARK_BUDGET_PER_CAST = 420;

// Shove's front: duration and ease (must match the shell's EXPAND curve, 1-(1-t)^2.6).
export const SHOVE_FRONT_S = 0.34;
const SHOVE_EASE = 2.6;
/** Seconds after the cast at which the Shove front reaches distance d of a field of radius R. */
export function shoveFrontDelay(d, R) {
  const e = Math.max(0, Math.min(1, d / Math.max(1, R)));
  return SHOVE_FRONT_S * (1 - Math.pow(1 - e, 1 / SHOVE_EASE));
}

// Deterministic cosmetic stream (no Math.random, no sim RNG).
function hashString(text) {
  let h = 2166136261;
  const s = String(text);
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function unit(seed, i) {
  let n = (seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function reducedFlags(state) {
  const v = state && state.settings && state.settings.video;
  const a = state && state.settings && state.settings.accessibility;
  return {
    motion: !!(v && v.motionReduce) || !!(a && (a.reducedMotion || a.motionReduce)),
    flash: !!(v && v.flashReduce) || !!(a && (a.flashReduce || a.reducedFlash)),
  };
}

const BODY_TYPES = new Set(['ship', 'asteroid', 'debris', 'pickup', 'payload', 'cargo', 'drone', 'wreck', 'mine']);

export class PowerFx {
  /**
   * @param {THREE.Object3D} scene
   * @param {{toLocal:Function, flashLight?:Function, distortion?:Function}} host
   */
  constructor(scene, host = {}) {
    this.scene = scene;
    this.host = host;
    this.sparks = new SparkField(scene);
    this.shells = new ShockShell(scene);
    this.sheets = new ForceSheetField(scene);
    this.p = sparkSpec();
    this.s = shellSpec();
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
    this.pendingHits = [];
    this.stats = { casts: 0, particles: 0, shells: 0, sheets: 0, lights: 0, boundaries: 0 };
    this.reduced = { motion: false, flash: false };
    this.budgetActive = false;
    this._seen = new Set();
    this._chargeBlinkNext = new Map();
    this._chargeSeenAt = new Map();
    this.activeStakes = new Map();
    this._plowPocket = [];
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
    Object.assign(this.s, { x: 0, y: -5000, z: 0, birth: t, from: 1, to: 1, life: 0.3, halfWidth: 0.01, r: 0, g: 0, b: 0, alpha: 0.0001, mode: SHELL_MODE.EXPAND, arcStart: 0, arcSpan: 0, seed: 0 });
    this.shells.emit(this.s);
    Object.assign(this.sheet, {
      x0: 0, y0: -5000, z0: 0, birth: t, p1: 0, p2: 1, p3: 2, life: 0.3,
      w0: 0.1, w1: 0.1, height: 0.01, bow: 0.2,
      r0: 0, g0: 0, b0: 0, kind: SHEET_KIND.BOW_WALL, r1: 0, g1: 0, b1: 0, matter: 0,
      alpha: 0.0001, seed: 0, speed: 1, ease: 2,
    });
    this.sheets.emit(this.sheet);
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

  /**
   * SHOVE — a pressure front sweeps out from the hull and slams what it meets.
   *   0 ms   white-hot core flash on the hull, warm HeroLight spike, refraction punch, thin
   *          shell born at the hull.
   *   80 ms  the front is ~60 % out, braking; a cooler second shock trails it; sparks race
   *          ahead of it; deck dust is kicked outward exactly when the front reaches it.
   *   250 ms the front reaches the field's TRUE edge; every body it touched sparks on the side
   *          facing the ship and sheds a puff, at the moment the front arrives there.
   *   1 s    sparks cooled to embers, dust settling; faint echo fronts every 0.7 s while the
   *          sim's repulsor field persists; its true edge stays drawn as a hairline.
   */
  shove(gx, gz, R, fieldId, state) {
    const seed = hashString(`${fieldId}:${Math.round(this.time * 1000)}`);
    emitShovePower(this, gx, gz, R, fieldId, state, { shoveFrontDelay, SHOVE_FRONT_S, SHOVE_EASE, seed });
  }

  pull(gx, gz, R, fieldId, state) {
    const seed = hashString(String(fieldId) + ':' + Math.round(this.time * 1000));
    emitPullPower(this, gx, gz, R, fieldId, state, { seed });
  }

  _pullMotes(x, z, R, seed, base, n, t0) {
    // Motes start on the rim and fall the whole radius in ~0.9 s (r(t) = R - a t^2 / 2), spiralling.
    const p = this.p;
    for (let i = 0; i < n; i++) {
      const a = unit(seed, base + i) * TAU;
      const rho = R * (0.82 + 0.18 * unit(seed, base + 5000 + i));
      const fallS = 0.75 + 0.35 * unit(seed, base + 9000 + i);
      p.x = x + Math.cos(a) * rho; p.y = 1.3; p.z = z + Math.sin(a) * rho;
      p.vx = 0; p.vy = 0; p.vz = 0; p.birth = t0 + 0.04 * unit(seed, base + 7000 + i); p.life = fallS * 0.97;
      p.size0 = 2.0; p.size1 = 1.2; p.drag = 0; p.stretch = 0.08;
      p.r0 = 0.9; p.g0 = 1.0; p.b0 = 2.4; p.r1 = 4.5; p.g1 = 3.8; p.b1 = 7.5; p.shape = SPARK_SHAPE.STREAK; p.blend = SPARK_ADD;
      p.cx = x; p.cz = z; p.accel = (2 * rho) / (fallS * fallS); p.swirl = 0.9 + 0.5 * unit(seed, base + 8000 + i);
      this.sparks.emit(p);
      this.stats.particles++;
    }
  }

  _sustainWells(state) {
    const list = state && state.fields && state.fields.active;
    const t = this.time;
    for (const w of this.wells.values()) w.alive = false;
    if (Array.isArray(list)) {
      for (let i = 0; i < list.length; i++) {
        const f = list[i];
        if (!f || f.kind !== 'well' || !f.center || !(f.radius > 0)) continue;
        const w = this.wells.get(String(f.id));
        if (!w) continue;
        const l = this._toLocal(f.center.x, f.center.z);
        w.x = l.x; w.z = l.z; w.R = f.radius; w.alive = true;
      }
    }
    for (const [id, w] of this.wells) {
      if (!w.alive) {
        if (t - w.born < 0.5) continue;
        emitPullReleaseAfterglow(this, w, t);
        this.wells.delete(id);
        continue;
      }
      if (this.reduced.motion) continue;
      if (t >= w.nextRing) {
        w.nextRing = t + 0.34; w.n++;
        this._pullMotes(w.x, w.z, w.R, w.seed, 20000 + w.n * 64, this.budgetActive ? 24 : 42, t);
      }
      if (t >= (w.nextStream || 0)) {
        w.nextStream = t + (this.budgetActive ? 0.56 : 0.44);
        emitPullStreams(this, w.x, w.z, w.R, w.seed, w.n + 1, t, 0.72, this.budgetActive, this.reduced.motion);
      }
      if (t >= w.nextCore) {
        w.nextCore = t + 0.14;
        this._spark(w.x, 2.2, w.z, 0, 0, 0, t, 0.2, 10 + 4 * unit(w.seed, 300 + w.n), 6, 0, 0, 5, 4.5, 8.5, 2.5, 2, 5, SPARK_SHAPE.GLOW, SPARK_ADD);
      }
      if (t >= w.nextBody) {
        w.nextBody = t + 0.15;
        this._pullBodies(state, w, t);
      }
    }
  }

  _pullBodies(state, w, t) {
    const list = state && state.entityList;
    if (!list) return;
    let n = 0;
    for (let i = 0; i < list.length && n < 12; i++) {
      const e = list[i];
      if (!e || e.alive === false || !e.pos || e.id === state.playerId || !BODY_TYPES.has(e.type)) continue;
      const l = this._toLocal(e.pos.x, e.pos.z);
      const lx = l.x;
      const lz = l.z;
      const dx = w.x - lx;
      const dz = w.z - lz;
      const d = Math.hypot(dx, dz);
      if (d > w.R || d < 4) continue;
      n++;
      const ux = dx / d;
      const uz = dz / d;
      const rad = Number.isFinite(e.radius) ? e.radius : 6;
      for (let k = 0; k < 2; k++) {
        const side = (k ? 1 : -1) * rad * 0.6;
        const v = 70 + 40 * k;
        this._spark(lx - uz * side, 1.6, lz + ux * side, ux * v, 0, uz * v, t, 0.24, 1.2, 0.5, 1.5, 0.08,
          1.4, 1.5, 3.2, 3.0, 2.6, 5.0, SPARK_SHAPE.STREAK, SPARK_ADD);
      }
    }
  }

  /**
   * BOMB — a charge you stuck, then a blast that clears the space around it.
   *   0 ms   a one-frame white flash; a room-lighting HeroLight; a refraction punch.
   *   80 ms  a fireball 3-4x the canister (hot additive lobes rolling outward), a thin shock
   *          front racing to the blast edge, sparks and hot chips flung out radially.
   *   250 ms the fire has cooled into rolling soot (alpha matter, darkens what is behind it);
   *          embers drift; chips tumble on.
   *   1 s    the soot thins and drifts on the momentum it was given; last embers wink out.
   */
  bomb(gx, gz, radius, id, opts = null) {
    const seed = hashString('bomb:' + String(id) + ':' + Math.round(this.time * 1000));
    emitBombPower(this, gx, gz, radius, id, opts, seed);
  }

  pinFired(p) {
    const seed = hashString('pin:' + String(p && p.seedId) + ':' + Math.round(this.time * 1000));
    emitPinAnchorFired(this, p, seed);
  }

  pinLanding(p, locked) {
    const seed = hashString('pinland:' + String(p && p.seedId) + ':' + Math.round(this.time * 1000));
    emitPinAnchorLanding(this, p, locked, seed);
  }

  pinEnded() {
    const pin = this.pin;
    this.pin = null;
    if (!pin) return;
    const t = this.time;
    for (let i = 0; i < 6; i++) {
      const a = unit(pin.seed, 400 + i) * TAU;
      this._spark(pin.x, 1.8, pin.z, Math.cos(a) * 25, 0, Math.sin(a) * 25, t, 0.8, 5, 14, 1.5, 0, 0.35, 0.5, 0.6, 0.2, 0.25, 0.3, SPARK_SHAPE.PUFF, 0.6);
    }
  }

  _sustainPin(state) {
    const pin = this.pin;
    if (!pin) return;
    const ms = state && state.massSeed;
    const t = this.time;
    const ent = ms && ms.seedId != null && state.entities && state.entities.get ? state.entities.get(ms.seedId) : null;
    if (ent && ent.pos) { const l = this._toLocal(ent.pos.x, ent.pos.z); pin.x = l.x; pin.z = l.z; }
    if (pin.phase === 'travel' && ent && ent.pos && !this.reduced.motion) {
      // The flying seed leaves a trail of short-lived hot streaks (a ribbon of light behind it).
      this._spark(pin.x, 1.9, pin.z, 0, 0, 0, t, 0.22, 6, 1.2, 0, 0, 8, 12, 14, 1, 3, 4, SPARK_SHAPE.GLOW, SPARK_ADD);
    }
    // A standing post: a steady marker light every frame and short inward claw ticks each second
    // (no rings around the anchor — owner 2026-11-23).
    if (pin.phase === 'held') {
      sustainPinAnchor(this, pin);
      this._spark(pin.x, 2.2, pin.z, 0, 0, 0, t, 0.05, 6, 6, 0, 0, 3, 7, 8, 3, 7, 8, SPARK_SHAPE.GLOW, SPARK_ADD);
    }
    if (pin.phase === 'held' && t >= pin.next) {
      pin.next = t + 1;
      pin.n++;
      this._spark(pin.x, 2, pin.z, 0, 0, 0, t, 0.3, 7, 4, 0, 0, 3, 6.5, 7.5, 1, 2, 2.5, SPARK_SHAPE.GLOW, SPARK_ADD);
      if (!this.reduced.motion) {
        const baseA = (pin.n % 2) * (Math.PI / 4);
        for (let i = 0; i < 4; i++) {
          const a = baseA + i * (Math.PI / 2);
          const r0 = 18;
          this._spark(pin.x + Math.cos(a) * r0, 1.8, pin.z + Math.sin(a) * r0,
            -Math.cos(a) * 52, 0, -Math.sin(a) * 52, t, 0.28, 1.3, 0.4, 3.2, 0.05,
            2.2, 5.4, 6.4, 0.6, 1.8, 2.2, SPARK_SHAPE.STREAK, SPARK_ADD);
        }
      }
    }
    if (t - pin.born > 60) this.pin = null;
  }

  /**
   * PLOW — a blade of force pushed ahead of the bow that scrapes rocks out of the way.
   * Drawn as straight wedge flank rails, forward streaming grit, and crackling bow-to-rock arcs
   * (no concentric arcs or per-rock rings — owner 2026-11-23).
   */
  _sustainPlow(state) {
    sustainPlowPower(this, state, hashString);
  }

  /** Plow launch: twin massive forward curved shock walls and burning wakes (no arc ring). */
  plowLaunched(p, state) {
    const seed = hashString('plowlaunch:' + Math.round(this.time * 1000));
    emitPlowLaunchedPower(this, p, state, seed);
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
  gunMuzzle(family, x0, z0, angle, isPlayer) {
    const { x, z } = this._toLocal(x0, z0);
    const t = this.time;
    const ca = Math.cos(angle); const sa = Math.sin(angle);
    const seed = (this.stats.particles * 2654435761) >>> 0;
    if (family === 'thump') {
      this._spark(x, 2.4, z, ca * 40, 0, sa * 40, t, 0.08, 14, 22, 4, 0, 9, 7.5, 5, 3, 1.6, 0.6, SPARK_SHAPE.GLOW, SPARK_ADD);
      for (let i = 0; i < 14; i++) {
        const a = angle + (unit(seed, 10 + i) - 0.5) * 0.9;
        const v = 220 + 260 * unit(seed, 30 + i);
        this._spark(x, 2.2, z, Math.cos(a) * v, 0, Math.sin(a) * v, t, 0.14 + 0.1 * unit(seed, 50 + i), 1.4, 0.4, 6, 0.03, 7, 5.5, 3.5, 2.2, 0.7, 0.15, SPARK_SHAPE.STREAK, SPARK_ADD);
      }
      for (let i = 0; i < 3; i++) {
        const a = angle + Math.PI + (unit(seed, 70 + i) - 0.5) * 1.4;
        this._spark(x, 1.8, z, Math.cos(a) * 30, 0, Math.sin(a) * 30, t, 0.6, 4, 11, 2, 0, 0.42, 0.4, 0.38, 0.3, 0.29, 0.28, SPARK_SHAPE.PUFF, 0.65);
      }
      return;
    }
    if (family === 'hose') {
      if (!isPlayer && unit(seed, 3) > 0.5) return; // NPC hoses fizz at half rate
      this._spark(x, 2.2, z, ca * 60, 0, sa * 60, t, 0.05, 3.2, 4.5, 6, 0, 6, 5, 3, 3, 1.5, 0.5, SPARK_SHAPE.GLOW, SPARK_ADD);
      const a = angle + (unit(seed, 5) - 0.5) * 0.5;
      this._spark(x, 2, z, Math.cos(a) * 260, 0, Math.sin(a) * 260, t, 0.08, 0.9, 0.3, 6, 0.025, 6, 5, 3, 2, 0.8, 0.2, SPARK_SHAPE.STREAK, SPARK_ADD);
      return;
    }
    if (family === 'pew' || family === 'needle') {
      this._spark(x, 2.2, z, ca * 40, 0, sa * 40, t, 0.06, 5, 8, 5, 0, 4, 6, 8, 1.5, 2.5, 4, SPARK_SHAPE.GLOW, SPARK_ADD);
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
    emitPinStakeCast(this, p, state);
  }

  staked(p, state) {
    const seed = hashString('stake:' + String(p && p.targetId) + ':' + Math.round(this.time * 1000));
    emitPinStaked(this, p, state, seed);
  }

  stakeReleased(p, state) {
    const seed = hashString('unstake:' + String(p && p.targetId) + ':' + Math.round(this.time * 1000));
    emitPinStakeReleased(this, p, state, seed);
  }

  _sustainStakes(state) {
    sustainPinStakes(this, state);
  }

  /**
   * MINING contact: the beam's energy shows where it lands — a hot point on the rock, chips and
   * sparks kicked back toward the ship. Called every frame while the beam is on (fixed cadence).
   */
  miningContact(gx, gz, nx, nz, verb, dt) {
    this._mineAcc = (this._mineAcc || 0) + Math.max(0, dt || 0);
    const { x, z } = this._toLocal(gx, gz);
    const t = this.time;
    const hot = verb === 'repair' ? [1.6, 4.5, 3.2] : [6, 4.6, 2.6];
    this._spark(x, 2.2, z, 0, 0, 0, t, 0.06, 5, 6, 0, 0, hot[0], hot[1], hot[2], hot[0] * 0.5, hot[1] * 0.5, hot[2] * 0.5, SPARK_SHAPE.GLOW, SPARK_ADD);
    if (this._mineAcc < 0.06) return;
    this._mineAcc %= 0.06;
    this._mineN = (this._mineN || 0) + 1;
    const base = Math.atan2(nz, nx);
    for (let i = 0; i < 4; i++) {
      const a = base + (unit(this._mineN, i) - 0.5) * 1.6;
      const v = 120 + 200 * unit(this._mineN, 10 + i);
      this._spark(x, 2, z, Math.cos(a) * v, 0, Math.sin(a) * v, t, 0.2, 1.4, 0.4, 5, 0.04, hot[0], hot[1], hot[2], hot[0] * 0.3, hot[1] * 0.2, hot[2] * 0.1, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
    if (verb !== 'repair') {
      const a = base + (unit(this._mineN, 20) - 0.5) * 1.2;
      this._spark(x, 2, z, Math.cos(a) * 60, 0, Math.sin(a) * 60, t, 0.7, 1.8, 1.4, 1.6, 0.004, 0.55, 0.45, 0.38, 0.3, 0.27, 0.25, SPARK_SHAPE.CHIP, 0.8);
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
   *   deny      a ring at the source swelling to the reach of the field it is about to lay.
   *   others    an engine flare and a short warning ring at the ship.
   */
  telegraph(p, state) {
    if (!p || p.entityId == null) return;
    const now = state && Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0;
    const exact = isRequiredDoctrineDangerTell(p, state?.playerId);
    if (exact && doctrineTellPresentationTick(state, p) > p.tick + p.durationTicks) return;
    const e = exact ? resolveDoctrineDangerTellSource(state, p, representativeActorForId(state, p.entityId))
      : state?.entities?.get?.(p.entityId);
    if (!e || !e.pos) return;
    const d = e.data || {};
    const row = enemyJobFor(d.enemyTypeId || d.lootTableId || d.archetypeId || (exact ? p.sourceEnemyTypeId : null));
    const job = (typeof d.combatJob === 'string' && d.combatJob)
      || (exact ? p.sourceCombatJob : null) || row?.job || null;
    const dur = Math.max(0.25, Math.min(4, (Number(p.durationTicks) || 60) / 60));
    const tells = this.tells || (this.tells = new Map());
    const key = exact ? JSON.stringify([e.id, p.sourceGeneration]) : e.id;
    const prev = tells.get(key);
    if (!prev && tells.size > 16) { const first = tells.keys().next().value; tells.delete(first); }
    const shouldBurst = !prev || (this.time - prev.lastBurst) >= 0.38;
    const seed = prev ? prev.seed : hashString('tell:' + e.id + ':' + Math.round(now * 60));
    tells.set(key, {
      id: e.id,
      targetId: p.targetId,
      job,
      phase: p.phase || null,
      born: prev ? prev.born : this.time,
      until: this.time + dur,
      exact: exact ? p : null,
      dur,
      lastBurst: shouldBurst ? this.time : prev.lastBurst,
      line: p.attackLine || null,
      seed,
    });
    if (!shouldBurst) return;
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
    this._spark(gx, 2.2, gz, 0, 0, 0, this.time, 0.16, Math.min(18, rad * 0.9), Math.min(26, rad * 1.3), 0, 0,
      c[0] * 1.2, c[1] * 1.2, c[2] * 1.2, c[0] * 0.3, c[1] * 0.3, c[2] * 0.3, SPARK_SHAPE.GLOW, SPARK_ADD);
    for (let i = 0; i < 6; i++) {
      const a = axis + (unit(seed, i + ((this.time * 10) | 0)) - 0.5) * 0.9;
      const v = 90 + 130 * unit(seed, 20 + i);
      this._spark(gx, 2.0, gz, Math.cos(a) * v, 0, Math.sin(a) * v, this.time, 0.22, 1.3, 0.4, 4.5, 0.04,
        c[0], c[1], c[2], c[0] * 0.25, c[1] * 0.25, c[2] * 0.25, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
  }

  endDoctrineTell(event) {
    const key = JSON.stringify([event.entityId, event.sourceGeneration]);
    const tell = this.tells?.get(key);
    if (tell?.exact && doctrineDangerTellEnds(tell.exact, event)) this.tells.delete(key);
  }

  _sustainTells(state) {
    const tells = this.tells;
    if (!tells || !tells.size) return;
    const t = this.time;
    const ents = state && state.entities;
    for (const [id, tl] of tells) {
      const exact = tl.exact;
      const cueTick = exact ? doctrineTellPresentationTick(state, exact) : null;
      if (exact ? cueTick > exact.tick + exact.durationTicks : t > tl.until) { tells.delete(id); continue; }
      const e = exact ? resolveDoctrineDangerTellSource(state, exact, representativeActorForId(state, tl.id))
        : ents?.get?.(id);
      if (!e || !e.pos || e.alive === false) { tells.delete(id); continue; }
      const a = this._toLocal(e.pos.x, e.pos.z); const ax = a.x; const az = a.z;
      const k = exact ? Math.min(1, Math.max(0, (cueTick - exact.tick) / exact.durationTicks))
        : (t - tl.born) / tl.dur; // 0 -> 1 over the wind-up
      const c = TELL_COLORS[tl.job] || TELL_COLORS.default;
      const target = tl.targetId != null ? ents?.get?.(tl.targetId) : null;
      const targetPos = exact && target?.occupantGeneration !== exact.targetGeneration
        ? { x: exact.targetX, z: exact.targetZ } : target?.pos;
      let bx = ax; let bz = az;
      if (tl.line && tl.line.to) { const b = this._toLocal(tl.line.to.x, tl.line.to.z); bx = b.x; bz = b.z; }
      else if (targetPos) { const b = this._toLocal(targetPos.x, targetPos.z); bx = b.x; bz = b.z; }
      const len0 = Math.hypot(bx - ax, bz - az);
      if (tl.phase === 'incoming_mass') {
        // Thrown rock / fast mass heading at the player: leading-edge glint + short slipstream
        // line along its real velocity vector, never concentric warning circles.
        const vx = Number.isFinite(e.vel && e.vel.x) ? e.vel.x : 0;
        const vz = Number.isFinite(e.vel && e.vel.z) ? e.vel.z : 0;
        const spd = Math.hypot(vx, vz);
        if (spd > 6) {
          const ux = vx / spd; const uz = vz / spd;
          const rad = Number.isFinite(e.radius) ? e.radius : 12;
          this._spark(ax + ux * rad * 0.85, 2.2, az + uz * rad * 0.85, 0, 0, 0, t, 0.06, Math.min(16, rad * 0.55), Math.min(12, rad * 0.4), 0, 0,
            c[0] * 1.1, c[1] * 1.1, c[2] * 1.1, c[0] * 0.6, c[1] * 0.6, c[2] * 0.6, SPARK_SHAPE.GLOW, SPARK_ADD);
        }
      } else if (tl.job === 'burst') {
        // Dive lane along the nose, reaching further as the fuse burns.
        const h = Number.isFinite(e.rot) ? e.rot : Math.atan2(bz - az, bx - ax);
        const L = 60 + 220 * k;
        this._lane(ax, az, ax + Math.cos(h) * L, az + Math.sin(h) * L, c, 0.5 + 0.8 * k, true, t);
        this._spark(ax, 2.2, az, 0, 0, 0, t, 0.05, 6 + 4 * k, 6 + 4 * k, 0, 0, c[0] * 1.5, c[1] * 1.5, c[2] * 1.5, c[0], c[1], c[2], SPARK_SHAPE.GLOW, SPARK_ADD);
      } else if (tl.job === 'reach' && len0 > 4) {
        // Charge-up line on the floor: dim and wide early, bright and thin just before the shot.
        this._lane(ax, az, bx, bz, c, 0.25 + 1.2 * k * k, false, t, 1.6 - 0.9 * k);
      } else if (tl.job === 'seize' && len0 > 4) {
        const f = Math.min(1, 0.2 + k);
        this._lane(ax, az, ax + (bx - ax) * f, az + (bz - az) * f, c, 0.6 + 0.6 * k, true, t);
      } else if (tl.job === 'deny') {
        if (((t * 60) | 0) % 6 === 0) {
          const spin = k * Math.PI * 0.5;
          for (let i = 0; i < 4; i++) {
            const ang = spin + i * (Math.PI / 2);
            const v = 95 + 140 * k;
            this._spark(ax + Math.cos(ang) * 8, 1.6, az + Math.sin(ang) * 8, Math.cos(ang) * v, 0, Math.sin(ang) * v,
              t, 0.24, 1.4, 0.5, 3.0, 0.05, c[0], c[1], c[2], c[0] * 0.25, c[1] * 0.25, c[2] * 0.25, SPARK_SHAPE.STREAK, SPARK_ADD);
          }
        }
      } else {
        const h = Number.isFinite(e.rot) ? e.rot : 0;
        this._spark(ax - Math.cos(h) * 8, 2, az - Math.sin(h) * 8, 0, 0, 0, t, 0.05, 5 + 3 * k, 5, 0, 0, c[0], c[1], c[2], c[0], c[1], c[2], SPARK_SHAPE.GLOW, SPARK_ADD);
      }
    }
  }

  /** A lane of light between two points, redrawn per frame (dashed = moving dashes toward b). */
  _lane(ax, az, bx, bz, c, gain, dashed, t, width = 1.1) {
    const len = Math.hypot(bx - ax, bz - az);
    if (!(len > 1)) return;
    const ux = (bx - ax) / len; const uz = (bz - az) / len;
    const n = Math.max(4, Math.min(20, Math.round(len / 14)));
    const scroll = dashed ? (t * 3) % 1 : 0;
    for (let i = 0; i < n; i++) {
      const f = (i + scroll) / n;
      const segLen = dashed ? len / n * 0.55 : len / n;
      this._spark(ax + (bx - ax) * f, 1.8, az + (bz - az) * f, ux * 4, 0, uz * 4, t, 0.05, width, width, 0, segLen / 4,
        c[0] * gain, c[1] * gain, c[2] * gain, c[0] * gain, c[1] * gain, c[2] * gain, SPARK_SHAPE.STREAK, SPARK_ADD);
    }
  }

  /**
   * Signature hits for guns that must not share the autocannon's look (combat lead's list):
   * bank stream = gold thread that ricochets; disc / glaive = a spinning edge biting in;
   * singularity mortar = a pull, then a pop; debris orbit = hard chunks; tumbler = a spin read.
   * Returns true when the weapon has its own grammar.
   */
  _signatureImpact(weaponId, x0, z0, nx, nz, hitShield, targetId) {
    const id = String(weaponId);
    const kind = id.includes('bank_stream') ? 'stream' : (id.includes('disc_launcher') || id.includes('glaive')) ? 'blade'
      : id.includes('singularity_mortar') ? 'mortar' : id.includes('debris_orbit') ? 'debris' : id.includes('tumbler') ? 'tumbler' : null;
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

  _bodyHits(state, gx, gz, cx, cz, R, t0, seed, scale) {
    const list = state && state.entityList;
    if (!list || !list.length) return;
    const playerId = state.playerId;
    const hits = this.pendingHits;
    hits.length = 0;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || e.alive === false || !e.pos || e.id === playerId || !BODY_TYPES.has(e.type)) continue;
      const dx = e.pos.x - gx;
      const dz = e.pos.z - gz;
      const d = Math.hypot(dx, dz);
      const rad = Number.isFinite(e.radius) ? e.radius : 6;
      if (d - rad > R || d < 1) continue;
      hits.push({ d, dx: dx / d, dz: dz / d, rad, ex: e.pos.x, ez: e.pos.z, id: e.id });
    }
    hits.sort((a, b) => a.d - b.d);
    const n = Math.min(hits.length, Math.round(22 * scale));
    for (let h = 0; h < n; h++) {
      const hit = hits[h];
      const contact = Math.max(0, hit.d - hit.rad);
      const birth = t0 + shoveFrontDelay(contact, R);
      const at = this._toLocal(hit.ex - hit.dx * hit.rad * 0.9, hit.ez - hit.dz * hit.rad * 0.9);
      const ax = at.x;
      const az = at.z;
      const base = Math.atan2(hit.dz, hit.dx);
      const hs = (seed + h * 7919) >>> 0;
      if (hit.id != null) this.trails.set(hit.id, { from: birth, until: birth + 0.75, r: 4.5, g: 3.2, b: 1.6 });
      this._spark(ax, 2, az, 0, 0, 0, birth, 0.12, 8 + hit.rad * 0.5, 16 + hit.rad, 0, 0, 6, 5, 3.6, 2, 0.9, 0.3, SPARK_SHAPE.GLOW, SPARK_ADD);
      const nS = 9;
      for (let i = 0; i < nS; i++) {
        const a = base + (unit(hs, i) - 0.5) * 1.6;
        const v = 140 + 220 * unit(hs, 50 + i);
        this._spark(ax, 2, az, Math.cos(a) * v, 0, Math.sin(a) * v, birth, 0.28 + 0.2 * unit(hs, 100 + i), 1.3, 0.4, 4.5, 0.03,
          6.5, 5.5, 4.0, 2.4, 0.8, 0.2, SPARK_SHAPE.STREAK, SPARK_ADD);
      }
      for (let i = 0; i < 2; i++) {
        const a = base + (unit(hs, 200 + i) - 0.5) * 1.2;
        const v = 28 + 36 * unit(hs, 210 + i);
        this._spark(ax, -0.9, az, Math.cos(a) * v, 0, Math.sin(a) * v, birth, 0.55 + 0.28 * unit(hs, 220 + i), 3.5 + hit.rad * 0.2, 7.5 + hit.rad * 0.35, 1.8, 0,
          0.42, 0.38, 0.35, 0.28, 0.26, 0.24, SPARK_SHAPE.PUFF, SPARK_MATTER * 0.65);
      }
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
  _sustain(state) {
    const list = state && state.fields && state.fields.active;
    const t = this.time;
    const arenaFlow = this._arenaFlow || (this._arenaFlow = new Map());
    if (Array.isArray(list)) {
      for (let i = 0; i < list.length; i++) {
        const f = list[i];
        if (!f || (f.kind !== 'repulsor' && f.kind !== 'well' && f.kind !== 'seed') || !f.center || !(f.radius > 0)) continue;
        const id = String(f.id);
        const { x, z } = this._toLocal(f.center.x, f.center.z);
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
            if (f.kind === 'well') {
              this._pullMotes(x, z, R, flow.seed, 10000 + flow.n * 32, 10, t);
            } else {
              for (let k = 0; k < 8; k++) {
                const a = unit(flow.seed, 4000 + flow.n * 19 + k) * TAU;
                const rho = 18 + R * 0.72 * unit(flow.seed, 5000 + flow.n * 19 + k);
                const v = 55 + 65 * unit(flow.seed, 6000 + flow.n * 19 + k);
                this._spark(x + Math.cos(a) * rho, 1.1, z + Math.sin(a) * rho, Math.cos(a) * v, 0, Math.sin(a) * v,
                  t, 0.55, 1.2, 0.4, 2.0, 0.03, 1.8, 1.2, 0.6, 0.45, 0.25, 0.08, SPARK_SHAPE.STREAK, SPARK_ADD);
              }
            }
          }
        }
      }
    }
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
    this.sparks.clear();
    if (this.sheets) this.sheets.clear();
    if (this.shells) {
      if (typeof this.shells.clear === 'function') this.shells.clear();
      else {
        this.shells.held?.clear();
        this.shells.cursor = 0;
        this.shells.highWater = 0;
        this.shells.liveUntil = -1;
        if (this.shells.geometry) this.shells.geometry.instanceCount = 0;
        if (this.shells.mesh) this.shells.mesh.visible = false;
      }
    }
    this.echoes.clear();
    this.wells.clear();
    this.tells?.clear();
    this.trails.clear();
    this.castFields.clear();
    this._arenaFlow?.clear();
    this._chargeBlinkNext?.clear();
    this._chargeSeenAt?.clear();
    this.activeStakes?.clear();
    this.sched.length = 0;
    if (this._mortarPops) this._mortarPops.length = 0;
    this.pin = null;
    this.plow = null;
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
        // Follows pause and slow motion; large forward jumps stay bounded.
        this.time += step > 0 && step < 0.25 ? step : 0;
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
    this.shells.time = this.time;
    this.sheets.time = this.time;
    this.sheets.beginSustained();
    this._sustain(state);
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
    const a = this.sparks.update(this.time, { reducedFlash: this.reduced.flash, budgetActive });
    const b = this.shells.update(this.time, { reducedFlash: this.reduced.flash });
    const c = this.sheets.update(this.time, { reducedMotion: this.reduced.motion, reducedFlash: this.reduced.flash, budgetActive });
    return a || b || c;
  }

  reproject(dx, dz) {
    this.sparks.reproject(dx, dz);
    this.shells.reproject(dx, dz);
    this.sheets.reproject(dx, dz);
    for (const echo of this.echoes.values()) { echo.x += dx; echo.z += dz; }
    for (const w of this.wells.values()) { w.x += dx; w.z += dz; }
    if (this.pin) { this.pin.x += dx; this.pin.z += dz; }
    if (this.plow) { this.plow.x += dx; this.plow.z += dz; }
  }

  inspect() {
    return {
      time: this.time, ...this.stats,
      sparkSlots: this.sparks.highWater,
      shellSlots: this.shells.highWater,
      sheetSlots: this.sheets.highWater,
      sustainedSheets: this.sheets.sustainedCursor,
      echoes: this.echoes.size,
    };
  }

  dispose() {
    this.sparks.dispose();
    this.shells.dispose();
    this.sheets.dispose();
    this.echoes.clear();
    this.wells.clear();
    this._chargeBlinkNext?.clear();
    this._chargeSeenAt?.clear();
    this.activeStakes?.clear();
  }
}

/** Precompile specimen: all kit programs (sparks, shells, force sheets) compile behind the loading veil. */
export function createPowerFxPrecompileGroup() {
  const group = new THREE.Group();
  group.name = 'SF_Precompile_VfxKit';
  const fx = new PowerFx(group, {});
  fx.time = 0.05;
  fx.warm();
  fx.shove(0, 0, 60, 'precompile', null);
  fx.sparks.update(0.05);
  fx.shells.update(0.05);
  fx.sheets.update(0.05);
  fx.sparks.mesh.visible = true;
  fx.shells.mesh.visible = true;
  fx.sheets.mesh.visible = true;
  return group;
}
