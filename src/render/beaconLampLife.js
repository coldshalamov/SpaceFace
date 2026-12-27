// Beacon lamp life (inf-beacon-lamp).
//
// World beacons are a real sim family — a claim beacon is a 250-credit deployable that holds a
// safe zone on a 45 s lease, lures hostile ships, and fights over its spot — and they carry
// authored motion life (mooring sway, claim lean, warn sway). What they never had is a light
// read: `strobeHz: 0` in the motion table, and no lamp anywhere, so the buoy a player paid for
// read as a dark stick. Far-plane traffic already answers like traffic (double-flash strobes);
// the buoy at arm's length says nothing at all.
//
// Decision layer (pure, headless-testable):
//   resolveBeaconLampPlan — one beacon's lamp plan: a running light for permanent buoys, a
//     STEADY safe light for a claim beacon holding its zone, and a hazard double-pulse once
//     its lease is nearly up. The hazard pattern is the lamp-bus channel
//     (beaconHazardLampGain in lampBus.js): two flashes then a genuinely unlit gap, so the
//     danger warning reads in greyscale from its pattern alone, and the steady safe state
//     is distinct from it without needing colour. Reduced motion stretches the hazard
//     period; it never silences the warning.
//
// One fluted additive lens per live mast. Only its light breathes.
// The hardware remains at the same size through the hazard cycle.

import { finite, clamp01 } from '../core/math.js';
import * as THREE from 'three';
import { beaconHazardLampGain } from './lampBus.js';

// The warn window: expireAt inside this reads as "lease nearly up" — the same boundary the
// mooring sway uses for its harder, faster warn rock.
export const BEACON_LAMP_WARN_S = 8;

// Safe state: a claim beacon holding its zone is STEADY — one constant, clearly lit level.
// Steady-vs-double-flash is the greyscale cue: safe never pulses, hazard never holds.
export const BEACON_SAFE_STEADY_GLOW = 0.85;

// Running light: permanent buoys breathe slow and shallow, always lit.
export const BEACON_RUNNING_PERIOD_S = 4.8;
export const BEACON_RUNNING_FLOOR = 0.42;

// Reduced motion stretches every period; a dark lamp is a dead lamp, never an accessibility win.
export const BEACON_REDUCED_PERIOD_MUL = 3;

// Colors: a permanent buoy runs a cool nav light; a working claim beacon wears claim green;
// the warn window goes amber-red. Linear-ish sRGB hexes, read by MeshBasicMaterial directly.
export const BEACON_LAMP_COLORS = Object.freeze({
  running: 0x9adfff,
  working: 0x66ffc8,
  warn: 0xff8a4a,
  rangeGreen: 0x4cff75,
  rangeRed: 0xff2638,
});

// Bounded slots: claim beacons cap at 2 active by design; scenery buoys in one sector are few.
export const BEACON_LAMP_CAP = 12;

// Fortify devices and site Bank Plates share the beacon entity type. Their
// own emitters show power and damage. They have no buoy mast to seat a bead.
function hasBeaconMast(entity) {
  return entity?.type === 'beacon' && entity.alive !== false && !!entity.pos
    && !entity.data?.swarmFortify?.deviceId && !entity.data?.siteBankPlate;
}

/** Deterministic per-entity phase in [0,1): the same low-discrepancy hash habit the motion tracker uses. */
export function beaconLampPhase(entityId) {
  let hash = 2166136261;
  const text = String(entityId);
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return ((hash >>> 0) / 4294967296 + 0.38196601125) % 1;
}

/**
 * One beacon's lamp plan. Fields (all written on reuse):
 *   live     false when this entity is not a lamp-bearing beacon (caller releases the slot)
 *   mode     'running' | 'working' | 'warn'
 *   glow01   lamp brightness this instant, 0..1; only the hazard double-pulse reaches
 *            ~0, in its unlit gap — every other live mode stays lit
 *   colorHex the lamp color for the current mode
 *
 * Deterministic off (entity id, state.simTime) — no RNG, no wall time.
 */
export function resolveBeaconLampPlan(entity, now, reduced = false, out = {}) {
  out.live = false;
  out.mode = 'running';
  out.glow01 = 0;
  out.colorHex = BEACON_LAMP_COLORS.running;
  if (!hasBeaconMast(entity) || entity.data?.laneBeaconDead
    || !Number.isFinite(entity.pos.x) || !Number.isFinite(entity.pos.z)) return out;
  const t = finite(now);
  const phase = beaconLampPhase(entity.id);
  const mul = reduced ? BEACON_REDUCED_PERIOD_MUL : 1;
  const data = entity.data || {};
  if (data.storyPropKind === 'dione_range_flag' && Number.isFinite(data.rangeGreenUntil)) {
    out.live = true;
    if (t < data.rangeGreenUntil) {
      out.mode = 'range-green'; out.colorHex = BEACON_LAMP_COLORS.rangeGreen; out.glow01 = 1;
    } else {
      out.mode = 'range-red'; out.colorHex = BEACON_LAMP_COLORS.rangeRed;
      // A slow pulse distinguishes hold-fire from the steady green, including reduced motion.
      const period = reduced ? 4.8 : 2.4;
      out.glow01 = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t / period * Math.PI * 2));
    }
    return out;
  }
  const expireAt = Number(data.expireAt);
  const claim = data.storyPropKind === 'claim_beacon';
  out.live = true;
  if (claim && Number.isFinite(expireAt) && expireAt - t < BEACON_LAMP_WARN_S) {
    // Lease nearly up (several seconds of notice): the lamp-bus hazard double-pulse —
    // two flashes, then a genuinely unlit gap. No floor: darkness is part of the warning.
    // Reduced motion stretches the period; the warning is slowed, never silenced.
    out.mode = 'warn';
    out.colorHex = BEACON_LAMP_COLORS.warn;
    out.glow01 = clamp01(beaconHazardLampGain(t, phase, mul));
    return out;
  }
  if (claim) {
    // Safe state: steady and lit — the greyscale-distinct counterpart of the hazard pulse.
    out.mode = 'working';
    out.colorHex = BEACON_LAMP_COLORS.working;
    out.glow01 = BEACON_SAFE_STEADY_GLOW;
    return out;
  }
  // Permanent buoy: a running light that breathes slow and shallow, always lit.
  const period = BEACON_RUNNING_PERIOD_S * mul;
  const c = (((t / period + phase) % 1) + 1) % 1;
  out.mode = 'running';
  out.colorHex = BEACON_LAMP_COLORS.running;
  out.glow01 = BEACON_RUNNING_FLOOR + (1 - BEACON_RUNNING_FLOOR)
    * (0.5 + 0.5 * Math.sin(c * Math.PI * 2));
  return out;
}

// Arrival and handoff radii describe a region of play. Their fixtures
// are much smaller. Keep this position on the physical cap of the mast.
function mastRadius(entity) {
  const r = Math.max(2, finite(entity?.radius, 5));
  const data = entity?.data;
  if (data?.assetRef === 'asset.slice.kessler_handoff_beacon') return Math.min(28, Math.max(36, r) * .32);
  if (data?.rescueExit || data?.rescueRole === 'beacon') return 14;
  return r;
}

export function beaconLampHeight(entity) {
  const r = mastRadius(entity);
  if (entity?.data?.rescueExit || entity?.data?.rescueRole === 'beacon') return r * .91;
  return r * 1.073;
}

export function beaconLampSize(entity) {
  return Math.max(.48, Math.min(2.36, mastRadius(entity) * .117));
}

// The fresnel steps and the dark gaps in the lens stay legible up
// close. Bake their intensity into one shared surface, retaining the
// material colour for the whole hazard/claim/traffic rhythm.
function createBeaconLens() {
  const steps = [
    [.55, -.69, .03], [.84, -.58, .12], [.94, -.52, 1.5], [.91, -.39, .34],
    [.82, -.33, .025], [.93, -.26, .025], [1, -.22, 1.3], [.92, 0, 4.1],
    [1, .22, 1.3], [.93, .26, .025], [.82, .33, .025], [.91, .39, .34],
    [.94, .52, 1.5], [.78, .58, .08], [.52, .59, .1], [.38, .66, 1.6], [0, .71, 3.1],
  ];
  const geometry = new THREE.LatheGeometry(steps.map(([r, y]) => new THREE.Vector2(r, y)), 12);
  const colors = new Float32Array(geometry.getAttribute('position').count * 3);
  for (let i = 0; i < colors.length / 3; i++) {
    const rib = Math.floor(i / steps.length) % 3 === 0;
    const gain = steps[i % steps.length][2] * (rib ? .26 : 1);
    colors.fill(gain, i * 3, i * 3 + 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/** Is this entity a beacon the lamp layer should track? Caller scans with this predicate. */
export function isLampBeacon(entity) {
  return hasBeaconMast(entity) && entity.id != null;
}

function createBeaconLampMaterial() {
  return new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
  });
}

/**
 * Tiny warmup mesh with the exact MeshBasicMaterial signature used by BeaconLampLayer so
 * precompile.js compiles and pins its WebGLProgram behind the loading veil.
 */
export function createBeaconLampPrecompileMesh() {
  const geometry = createBeaconLens();
  const material = createBeaconLampMaterial();
  material.opacity = 1;
  material.name = 'SF_Precompile_BeaconLamp';
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'SF_Precompile_BeaconLamp';
  mesh.renderOrder = 6;
  mesh.frustumCulled = false;
  return mesh;
}

export class BeaconLampLayer {
  constructor() {
    this.slots = new Map();
    // One shared geometry for every bead: the light body, not a per-beacon cost.
    this.geometry = createBeaconLens();
    this._rootWorldScale = new THREE.Vector3();
    // Recycle materials across beacon despawns instead of calling material.dispose(), which
    // drops WebGLPrograms.usedTimes to 0 and triggers mid-flight shader recompilation on the
    // next beacon admission.
    this._freeMaterials = [];
  }

  /**
   * One bounded pass over the scanned beacon entities. `scan` yields beacon entities
   * (radarContacts/entityList — the caller keeps the isLampBeacon predicate).
   * `now` is the presented sim time.
   */
  update(scan, now, reduced = false) {
    const epoch = (this.epoch = (this.epoch || 0) + 1);
    let admitted = 0;
    for (const entity of scan) {
      if (admitted >= BEACON_LAMP_CAP) break;
      if (!isLampBeacon(entity)) continue;
      admitted++;
      const plan = resolveBeaconLampPlan(entity, now, reduced, this._plan || (this._plan = {}));
      if (!plan.live) continue;
      let slot = this.slots.get(entity.id);
      const root = entity.view && entity.view.root;
      if (!root || typeof root.add !== 'function') continue;
      if (!slot) {
        const material = this._freeMaterials.length > 0
          ? this._freeMaterials.pop()
          : createBeaconLampMaterial();
        material.opacity = 0;
        const bead = new THREE.Mesh(this.geometry, material);
        bead.name = `sf-beacon-lamp-${entity.id}`;
        bead.renderOrder = 6;
        bead.scale.setScalar(0.001);
        root.add(bead);
        slot = { entityId: entity.id, root, bead, material };
        this.slots.set(entity.id, slot);
      } else if (slot.root !== root) {
        // Authored views can re-graft under a retained root; keep the bead on the live root.
        // Object3D.remove tolerates an absent child, so the stale root lets go unconditionally.
        slot.root.remove(slot.bead);
        slot.root = root;
        root.add(slot.bead);
      }
      slot.seen = epoch;
      slot.material.color.setHex(plan.colorHex);
      slot.material.opacity = clamp01(plan.glow01) * 0.95;
      const size = beaconLampSize(entity);
      // The procedural buoy root is already scaled by its radius. Lamp dimensions are in
      // world units, so inheriting that scale a second time turns the bead into a giant card.
      const scale = typeof root.getWorldScale === 'function'
        ? root.getWorldScale(this._rootWorldScale) : this._rootWorldScale.set(1, 1, 1);
      const sx = Math.max(1e-6, Math.abs(scale.x));
      const sy = Math.max(1e-6, Math.abs(scale.y));
      const sz = Math.max(1e-6, Math.abs(scale.z));
      slot.bead.position.y = beaconLampHeight(entity) / sy;
      slot.bead.scale.set(size / sx, size / sy, size / sz);
    }
    for (const [id, slot] of this.slots) {
      if (slot.seen === epoch) continue;
      slot.root.remove(slot.bead);
      slot.material.opacity = 0;
      if (this._freeMaterials.length < BEACON_LAMP_CAP) this._freeMaterials.push(slot.material);
      else slot.material.dispose();
      this.slots.delete(id);
    }
    return admitted;
  }

  clear() {
    for (const slot of this.slots.values()) {
      slot.root.remove(slot.bead);
      slot.material.opacity = 0;
      if (this._freeMaterials.length < BEACON_LAMP_CAP) this._freeMaterials.push(slot.material);
      else slot.material.dispose();
    }
    this.slots.clear();
  }

  dispose() {
    for (const slot of this.slots.values()) {
      slot.root.remove(slot.bead);
      slot.material.dispose();
    }
    this.slots.clear();
    for (const mat of this._freeMaterials) mat.dispose();
    this._freeMaterials.length = 0;
    this.geometry.dispose();
  }
}
