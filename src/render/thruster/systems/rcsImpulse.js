/**
 * RCS impulse system — short directional jets, structurally distinct from main plume.
 * Preallocated slots; fire/update never allocate after init.
 */

import {
  resolveImpulseTiming,
  sampleImpulseBody,
  sampleImpulseEnvelope,
} from './throttleResponse.js';
import {
  compileAccessibilityTables,
  createPresentationScratch,
  resolveAccessibilityPresentationInto,
} from './accessibility.js';
// resolveAccessibilityPresentationInto used by sampleRadiance
import { computeLayerRadiance } from '../materials/flowFlipbookMaterial.js';
import { PlumeLayers } from './plumeLayers.js';

/** A control jet shorter than this (WU, under a pixel at the chase camera) is spent: it is not drawn. */
const RCS_NIL_LENGTH_WU = 0.004;

function hexToRgb(hex, out) {
  if (typeof hex === 'string' && hex.length >= 7) {
    out[0] = parseInt(hex.slice(1, 3), 16) / 255;
    out[1] = parseInt(hex.slice(3, 5), 16) / 255;
    out[2] = parseInt(hex.slice(5, 7), 16) / 255;
  } else {
    out[0] = 0.9;
    out[1] = 0.95;
    out[2] = 1.0;
  }
}

export class RcsImpulsePool {
  constructor(recipe, opts = {}) {
    this.recipe = recipe;
    this.maxImpulses = opts.maxImpulses ?? 16;
    this.maxLayers = opts.maxLayers ?? 4;
    this.capacity = this.maxImpulses * this.maxLayers;
    this._allocCount = 0;
    this._frameAllocs = 0;
    this.activeImpulseCount = 0;
    this.activeSlotCount = 0;

    this._a11yTables = compileAccessibilityTables(recipe);
    this._presentation = createPresentationScratch(8);
    this._activeLayers = new Int32Array(this._presentation.roles.length);
    this._emptyA11y = {
      reducedMotion: false,
      reducedFlash: false,
      lowQuality: false,
      qualityTier: 'high',
    };
    // ONE timing record (recipe timing + the press ramp) for life, envelope, body and event light, so
    // nothing can retire an impulse while another reader is still drawing it.
    this._timing = resolveImpulseTiming(recipe.timing, { attack: 0, sustain: 0, release: 0, total: 0 });
    this._totalLife = this._timing.total;
    this._body = { born: 0, taper: 1 };

    // Compiled layers
    this._layerRole = new Array(this.maxLayers);
    this._layerEnabled = new Uint8Array(this.maxLayers);
    this._layerIntensity = new Float32Array(this.maxLayers);
    this._layerOpacity = new Float32Array(this.maxLayers);
    this._layerSoftEdge = new Float32Array(this.maxLayers);
    this._layerWidthScale = new Float32Array(this.maxLayers);
    this._layerLengthScale = new Float32Array(this.maxLayers);
    this._layerScroll = new Float32Array(this.maxLayers);
    this._layerColor = new Float32Array(this.maxLayers * 3);
    this._layerTextureId = new Array(this.maxLayers);
    this._layerBlend = new Array(this.maxLayers);
    this._layerCount = 0;
    const layers = recipe.layers || [];
    for (let i = 0; i < layers.length && this._layerCount < this.maxLayers; i++) {
      const L = layers[i];
      const idx = this._layerCount++;
      this._layerRole[idx] = L.role;
      this._layerEnabled[idx] = L.enabled === false ? 0 : 1;
      this._layerIntensity[idx] = L.intensity ?? 1;
      this._layerOpacity[idx] = L.opacity ?? 0.5;
      this._layerSoftEdge[idx] = L.softEdge ?? 0.3;
      this._layerWidthScale[idx] = L.widthScale ?? 1;
      this._layerLengthScale[idx] = L.lengthScale ?? 1;
      this._layerScroll[idx] = L.scrollSpeed ?? 1;
      const c = [0, 0, 0];
      hexToRgb(L.colorHex, c);
      this._layerColor[idx * 3] = c[0];
      this._layerColor[idx * 3 + 1] = c[1];
      this._layerColor[idx * 3 + 2] = c[2];
      this._layerTextureId[idx] = L.texture?.id || null;
      this._layerBlend[idx] = L.blend || 'additive';
      this._allocCount += 1;
    }

    this._phase = 0;
    this.impulses = new Array(this.maxImpulses);
    this._lit = new Array(this.maxImpulses);
    this._litCount = 0;
    for (let i = 0; i < this.maxImpulses; i++) {
      this.impulses[i] = {
        alive: false,
        age: 0,
        strength: 1,
        light: 0,
        origin: [0, 0, 0],
        axis: [0, 0, 1],
        // Drawn phase of this burst, kept for its whole life and shared by its layers.
        phase: 0,
        // Hot hostile drive (fh2-x-read-the-enemy-2): a hostile hull's control jets burn its warm
        // trim like its main drive; 0 keeps the authored cold-gas colours.
        warmth: 0,
        warmRgb: [0, 0, 0],
      };
      this._allocCount += 1;
    }

    this.slots = new Array(this.capacity);
    for (let i = 0; i < this.capacity; i++) {
      this.slots[i] = {
        alive: false,
        impulseIndex: -1,
        layerIndex: 0,
        layerRole: 'core',
        offset: [0, 0, 0],
        axis: [0, 0, 1],
        length: 0.5,
        width: 0.25,
        envelope: 0,
        phase: (i % 13) * 0.05,
        color: [0.9, 0.95, 1.0],
        warmth: 0,
        intensity: 1,
        // This impulse's own clock, 0 at ignition and 1 at the end of its burst. The shader reads
        // it to place the overpressure head, so a rapid double tap shows two heads at two
        // distances instead of one smeared glow.
        pulse: 0,
      };
      this._allocCount += 1;
    }

    this._result = {
      activeImpulseCount: 0,
      activeSlotCount: 0,
      frameAllocations: 0,
      roles: this._presentation.roles,
      roleCount: 0,
      presentation: this._presentation,
    };
  }

  get allocationCount() {
    return this._allocCount;
  }

  beginFrame() {
    this._frameAllocs = 0;
  }

  get frameAllocations() {
    return this._frameAllocs;
  }

  /**
   * Fire one control jet. `tint` ({ r, g, b, warmth }, 0..1) is the firing hull's hot drive: a
   * hostile's jets burn its warm trim; omitted or warmth 0 keeps the authored cold-gas colours.
   */
  fire(origin, axis, strength = 1, tint = null) {
    let index = -1;
    for (let i = 0; i < this.maxImpulses; i++) {
      if (!this.impulses[i].alive) { index = i; break; }
    }
    if (index < 0) {
      let oldestAge = -1;
      for (let i = 0; i < this.maxImpulses; i++) {
        if (this.impulses[i].age > oldestAge) {
          oldestAge = this.impulses[i].age;
          index = i;
        }
      }
    }
    const imp = this.impulses[index];
    // Count new bursts immediately so a sleeping family can wake without a pool scan.
    if (!imp.alive) this.activeImpulseCount++;
    imp.alive = true;
    imp.age = 0;
    imp.strength = strength;
    // Each burst takes the next golden-ratio step, so jets fired on the same tick never match and a
    // burst does not change pattern when an older one ahead of it ends.
    this._phase = (this._phase + 0.6180339887) % 1;
    imp.phase = this._phase;
    imp.origin[0] = origin[0];
    imp.origin[1] = origin[1];
    imp.origin[2] = origin[2];
    const len = Math.hypot(axis[0], axis[1], axis[2]) || 1;
    imp.axis[0] = axis[0] / len;
    imp.axis[1] = axis[1] / len;
    imp.axis[2] = axis[2] / len;
    const warmth = tint && tint.warmth > 0 ? Math.min(1, tint.warmth) : 0;
    imp.warmth = warmth;
    if (warmth > 0) {
      imp.warmRgb[0] = tint.r;
      imp.warmRgb[1] = tint.g;
      imp.warmRgb[2] = tint.b;
    }
    return index;
  }

  _findLayerIndex(role) {
    for (let i = 0; i < this._layerCount; i++) {
      if (this._layerRole[i] === role) return i;
    }
    return -1;
  }

  update(dt, a11y) {
    this.beginFrame();
    if (this.recipe.kind !== 'impulse_burst') {
      throw new Error('RcsImpulsePool requires kind=impulse_burst recipe');
    }
    const flags = a11y || this._emptyA11y;
    resolveAccessibilityPresentationInto(
      this.recipe,
      flags,
      this._presentation,
      this._a11yTables,
    );

    const geo = this.recipe.geometry;
    const prevActiveSlots = this.activeSlotCount;
    this.activeSlotCount = 0;
    this._litCount = 0;
    let layers = 0;
    for (let r = 0; r < this._presentation.roleCount; r++) {
      const li = this._findLayerIndex(this._presentation.roles[r]);
      if (li >= 0 && this._layerEnabled[li]) this._activeLayers[layers++] = li;
    }
    // Preserve pool order for rendering and event-light admission. Stop after the
    // last occupied slot, even when a family has a large reserve for combat.
    let remaining = this.activeImpulseCount;
    for (let i = 0; i < this.maxImpulses && remaining > 0; i++) {
      const imp = this.impulses[i];
      if (!imp.alive) continue;
      remaining--;
      imp.age += dt;
      if (imp.age > this._totalLife) {
        imp.alive = false;
        this.activeImpulseCount--;
        continue;
      }
      let env = sampleImpulseEnvelope(imp.age, this._timing);
      // Lights take the unmodified pressure, before the reduced-motion readability hold.
      imp.light = env * imp.strength;
      if (imp.light > 0.02) this._lit[this._litCount++] = imp;
      const body = sampleImpulseBody(imp.age, this._timing, this._body, env);
      if (flags.reducedMotion && this.recipe.accessibility?.reducedMotion?.holdMs) {
        const hold = this.recipe.accessibility.reducedMotion.holdMs / 1000;
        // The readability hold still arrives with the body (born), it does not switch on at 0.64.
        if (imp.age < hold) env = Math.max(env, 0.64 * body.born);
      }
      env *= imp.strength;
      // Retire on the BODY, not on the envelope: the envelope reaches ~0 while the card is still a long
      // jet (and strength scales it away earlier still, so a weak trim puff was cut sooner than a strong
      // one). A jet is hidden only when its length is already nil.
      if (!(imp.strength > 0.001)) continue;

      const launch = Math.min(1, imp.age / Math.max(1e-4, this._timing.attack));
      const pulse = this._totalLife > 0 ? Math.max(0, Math.min(1, imp.age / this._totalLife)) : 1;
      const warmth = imp.warmth || 0;
      const keep = 1 - warmth;
      const motion = flags.reducedMotion ? this.recipe.accessibility?.reducedMotion : null;
      for (let r = 0; r < layers && this.activeSlotCount < this.capacity; r++) {
        const li = this._activeLayers[r];
        const role = this._layerRole[li];
        const reducedLength = motion?.roleLengthScale?.[role] ?? 1;
        const reducedWidth = motion?.roleWidthScale?.[role] ?? 1;
        // On release the front stays put as the root leaves the nozzle.
        const reach = geo.baseLength * this._layerLengthScale[li]
          * (0.58 + 0.62 * launch) * reducedLength * body.born;
        const length = reach * body.taper;
        if (!(length > RCS_NIL_LENGTH_WU)) continue;
        const rootShift = reach - length;
        const slot = this.slots[this.activeSlotCount++];
        slot.alive = true;
        slot.impulseIndex = i;
        slot.layerIndex = li;
        slot.layerRole = role;
        slot.axis[0] = imp.axis[0];
        slot.axis[1] = imp.axis[1];
        slot.axis[2] = imp.axis[2];
        // The detached root: the card's origin moves down the jet (the plume extends along -axis from it).
        slot.offset[0] = imp.origin[0] - imp.axis[0] * rootShift;
        slot.offset[1] = imp.origin[1] - imp.axis[1] * rootShift;
        slot.offset[2] = imp.origin[2] - imp.axis[2] * rootShift;
        slot.length = length;
        slot.phase = imp.phase;
        // Width is born and spent with the body (a thread on the first tick, narrowing as the root leaves)
        // and narrows with chamber pressure in between.
        slot.width = geo.baseWidth * this._layerWidthScale[li] * (0.7 + env * 0.45) * reducedWidth
          * body.born * (0.45 + 0.55 * body.taper);
        slot.pulse = pulse;
        // Accessibility intensity belongs to the material uniform. Keeping envelope geometric
        // prevents reduced flash from being applied a second time through vThrottle.
        slot.envelope = env;
        slot.intensity = this._layerIntensity[li] * this._presentation.intensityScale * env;
        slot.color[0] = this._layerColor[li * 3] * keep + imp.warmRgb[0] * warmth;
        slot.color[1] = this._layerColor[li * 3 + 1] * keep + imp.warmRgb[1] * warmth;
        slot.color[2] = this._layerColor[li * 3 + 2] * keep + imp.warmRgb[2] * warmth;
        slot.warmth = warmth;
      }
    }
    // Only retire slots that were live last frame. Quiet settled flight used to
    // walk capacity every tick zeroing already-dead tails (O(maxImpulses*layers)).
    for (let i = this.activeSlotCount; i < prevActiveSlots; i++) {
      this.slots[i].alive = false;
    }

    this._result.activeImpulseCount = this.activeImpulseCount;
    this._result.activeSlotCount = this.activeSlotCount;
    this._result.frameAllocations = this._frameAllocs;
    this._result.roles = this._presentation.roles;
    this._result.roleCount = this._presentation.roleCount;
    this._result.presentation = this._presentation;
    return this._result;
  }
}

export function assertRcsStructurallyDistinct(mainRecipe, rcsRecipe) {
  const failures = [];
  if (rcsRecipe.kind !== 'impulse_burst') failures.push('RCS kind must be impulse_burst');
  if (mainRecipe.kind !== 'continuous_plume') failures.push('main kind must be continuous_plume');
  const mainLife = mainRecipe.timing.attack + mainRecipe.timing.sustain + mainRecipe.timing.release;
  const rcsLife = rcsRecipe.timing.attack + rcsRecipe.timing.sustain + rcsRecipe.timing.release;
  if (rcsLife > 0.55) failures.push('RCS total life > 0.55s');
  if (
    rcsRecipe.geometry.aspect === mainRecipe.geometry.aspect &&
    rcsRecipe.geometry.baseLength / rcsRecipe.geometry.baseWidth >
      (mainRecipe.geometry.baseLength / mainRecipe.geometry.baseWidth) * 0.85
  ) {
    failures.push('RCS aspect ratio too similar to main stream (miniature engine risk)');
  }
  if (rcsRecipe.throttle.idle > 0.02) failures.push('RCS must not hold continuous idle');
  if (rcsRecipe.geometry.baseLength >= mainRecipe.geometry.baseLength * 0.45) {
    failures.push('RCS baseLength too close to main plume length');
  }
  if (rcsRecipe.identity?.timingCharacter?.oneShot !== true) {
    failures.push('RCS timingCharacter.oneShot must be true');
  }
  const sameColors =
    rcsRecipe.layers[0]?.colorHex === mainRecipe.layers[0]?.colorHex &&
    rcsRecipe.layers[1]?.colorHex === mainRecipe.layers[1]?.colorHex;
  if (sameColors && rcsRecipe.geometry.aspect === mainRecipe.geometry.aspect) {
    failures.push('RCS differs only by tint/same aspect — insufficient identity separation');
  }
  return { ok: failures.length === 0, failures, rcsLife, mainLife };
}

export class RcsImpulseSystem extends PlumeLayers {
  constructor(THREE, recipe, opts = {}) {
    super(THREE, recipe, opts, new RcsImpulsePool(recipe, {
      maxImpulses: opts.maxImpulses ?? 16,
      maxLayers: opts.maxLayers ?? 4,
    }), true);
    // Do not stack the next jet over a still-rising one. A freight tug
    // breathes more slowly than an interceptor on the same held input.
    const timing = this.pool._timing;
    this.pulseInterval = timing.attack + timing.sustain + timing.release * 0.24;
  }

  assertLayerBindings() {
    const failures = [];
    if (!this.layerBatches) return { ok: false, failures: ['no GPU batches'] };
    for (let i = 0; i < this.layerBatches.length; i++) {
      const b = this.layerBatches[i];
      const li = b.layerIndex;
      if (b.material.userData.textureId !== this.pool._layerTextureId[li]) {
        failures.push(`${b.role}: texture mismatch`);
      }
      if (typeof b.material.then === 'function') failures.push(`${b.role}: promise material`);
      if (Math.abs(b.material.uniforms.uIntensity.value - this.pool._layerIntensity[li]) > 1e-4) {
        failures.push(`${b.role}: intensity`);
      }
    }
    return { ok: failures.length === 0, failures };
  }

  fire(origin, axis, strength = 1, tint = null) {
    return this.pool.fire(origin, axis, strength, tint);
  }

  /**
   * @param {number} dt
   * @param {object|null|undefined} a11y - omit/null uses pool empty a11y (no alloc)
   */
  update(dt, a11y) {
    if (this._disposed) return this.pool._result;
    this._time += dt || 0;
    const flags = a11y == null ? this._a11y : a11y;
    if (flags.qualityTier) this.setQualityTier(flags.qualityTier);
    const result = this.pool.update(dt, flags);

    // Quiet settled flight: after the first empty publish, skip event-light churn +
    // layer batch clear/commit/uniform writes. Fire() arms impulses before update, so
    // activeSlotCount>0 correctly leaves the quiet path on the spawn frame.
    if (!(result.activeSlotCount > 0) && this._quietEmpty) {
      return result;
    }

    this.eventLights.beginFrame();
    for (let i = 0; i < this.pool._litCount; i++) {
      const imp = this.pool._lit[i];
      this.eventLights.writeRcs(imp.origin, imp.light, result.presentation.eventLightScale);
    }
    this.eventLights.finalize();

    if (this.layerBatches && !this._disposed) {
      this._publishLayers(result, flags, dt || 0);
      this.group.visible = result.activeSlotCount > 0;
    }
    this._quietEmpty = !(result.activeSlotCount > 0);
    return result;
  }

  reset() {
    for (let i = 0; i < this.pool.maxImpulses; i++) {
      this.pool.impulses[i].alive = false;
      this.pool.impulses[i].age = 0;
    }
    this.pool.activeImpulseCount = 0;
    this.pool.activeSlotCount = 0;
    this._quietEmpty = false;
    for (let i = 0; i < this.pool.capacity; i++) this.pool.slots[i].alive = false;
    this._resetLayers();
  }

  sampleRadiance(role, envelope, a11y = {}) {
    const li = this.pool._findLayerIndex(role);
    if (li < 0) return 0;
    resolveAccessibilityPresentationInto(
      this.recipe,
      a11y,
      this.pool._presentation,
      this.pool._a11yTables,
    );
    return computeLayerRadiance(
      this.pool._layerIntensity[li],
      this.pool._presentation.intensityScale,
      envelope,
      !!a11y.reducedFlash,
    );
  }
}
