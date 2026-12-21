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
import {
  createFlowFlipbookMaterial,
  setMaterialUniforms,
  LAYER_ROLE_PACK,
  computeLayerRadiance,
  bindEnvelopeFromRecipe,
} from '../materials/flowFlipbookMaterial.js';
import {
  createSegmentedPlumeGeometry,
  resolveSegmentCount,
  segmentedVertexCount,
  segmentedIndexCount,
} from '../geometry/segmentedPlumeGeometry.js';
import { EventLightPool } from './eventLight.js';
import { foldClockRate } from '../materials/plumeFoldField.js';
import {
  assertDynamicBufferOwnerWritable,
  commitDynamicBufferOwner,
  markDynamicBufferItems,
  registerDynamicBufferOwner,
  replaceDynamicBufferAttribute,
  unregisterDynamicBufferOwner,
} from '../../dynamicBufferRanges.js';

const RCS_QUALITY_TIERS = ['high', 'medium', 'low'];
/** A control jet shorter than this (WU, under a pixel at the chase camera) is spent: it is not drawn. */
const RCS_NIL_LENGTH_WU = 0.004;
const RCS_DYNAMIC_ATTRIBUTE_KEYS = ['instOffset', 'instAxis', 'instParams', 'instDynamics', 'instColor', 'instWarmth'];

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
    for (let i = 0; i < this.maxImpulses; i++) {
      this.impulses[i] = {
        alive: false,
        age: 0,
        strength: 1,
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

    let aliveImp = 0;
    for (let i = 0; i < this.maxImpulses; i++) {
      const imp = this.impulses[i];
      if (!imp.alive) continue;
      imp.age += dt;
      if (imp.age > this._totalLife) {
        imp.alive = false;
        continue;
      }
      aliveImp += 1;
    }
    this.activeImpulseCount = aliveImp;

    const geo = this.recipe.geometry;
    const prevActiveSlots = this.activeSlotCount;
    this.activeSlotCount = 0;
    for (let i = 0; i < this.maxImpulses; i++) {
      const imp = this.impulses[i];
      if (!imp.alive) continue;
      const body = sampleImpulseBody(imp.age, this._timing, this._body);
      let env = sampleImpulseEnvelope(imp.age, this._timing);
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

      for (let r = 0; r < this._presentation.roleCount; r++) {
        const role = this._presentation.roles[r];
        const li = this._findLayerIndex(role);
        if (li < 0 || !this._layerEnabled[li]) continue;
        if (this.activeSlotCount >= this.capacity) break;
        const motionProfile = this.recipe.accessibility?.reducedMotion;
        const reducedLength = flags.reducedMotion ? (motionProfile?.roleLengthScale?.[role] ?? 1) : 1;
        const reducedWidth = flags.reducedMotion ? (motionProfile?.roleWidthScale?.[role] ?? 1) : 1;
        // THE PACKET, born and spent. A control jet throws a packet of gas and the packet keeps going;
        // the valve shuts behind it. So:
        //   press    the FRONT runs out of the nozzle (reach * born, born = the envelope's own attack) —
        //            the first tick is a stub, never the 105%-of-reach jet it used to be;
        //   hold     reach is reached and held (the launch term below only shapes the arrival);
        //   release  the FRONT stays where the gas got to and the ROOT leaves the nozzle down the jet
        //            (taper), exactly as plumeSlug does for the main drive. The jet is spent from the
        //            root side and is hidden only when its length is nil. It never retracts into its
        //            nozzle, which is the shape of a short trail of where the ship had been, not a shove.
        // Length is the lifecycle channel because it is the only one that reaches nothing: the fragment
        // stage draws 0.55 + 0.9 * envelope, so the envelope alone leaves ~26% brightness at zero.
        const launch = Math.min(1, imp.age / Math.max(1e-4, this._timing.attack));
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
        slot.pulse = this._totalLife > 0
          ? Math.max(0, Math.min(1, imp.age / this._totalLife))
          : 1;
        // Accessibility intensity belongs to the material uniform. Keeping envelope geometric
        // prevents reduced flash from being applied a second time through vThrottle.
        slot.envelope = env;
        slot.intensity = this._layerIntensity[li] * this._presentation.intensityScale * env;
        const warmth = imp.warmth || 0;
        const keep = 1 - warmth;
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

export class RcsImpulseSystem {
  constructor(THREE, recipe, opts = {}) {
    this.THREE = THREE;
    this.recipe = recipe;
    this.pool = new RcsImpulsePool(recipe, {
      maxImpulses: opts.maxImpulses ?? 16,
      maxLayers: opts.maxLayers ?? 4,
    });
    // Do not stack the next jet over a still-rising one. A freight tug
    // breathes more slowly than an interceptor on the same held input.
    const timing = this.pool._timing;
    this.pulseInterval = timing.attack + timing.sustain + timing.release * 0.24;
    this.eventLights = new EventLightPool(recipe, { maxLights: opts.maxEventLights ?? 8 });
    this.group = null;
    this.layerBatches = null;
    this._time = 0;
    this._a11y = opts.a11y || this.pool._emptyA11y;
    this._textures = opts.textures || {};
    this._disposed = false;
    this._quietEmpty = false;
    this._qualityTier = 'high';
    if (THREE) {
      this._initThree(THREE, opts);
      if (opts.scene) this.bindDynamicBuffers(opts.scene);
    }
  }

  getActiveGeometryStats() {
    if (!this.layerBatches || !this.layerBatches.length) {
      return { segments: 0, vertexCount: 0, indexCount: 0, tier: this._qualityTier };
    }
    const geo = this.layerBatches[0].mesh && this.layerBatches[0].mesh.geometry;
    const segments = geo?.userData?.plumeSegments
      ?? resolveSegmentCount(this.recipe, this._qualityTier);
    return {
      segments,
      vertexCount: geo?.userData?.plumeVertexCount ?? segmentedVertexCount(segments),
      indexCount: geo?.userData?.plumeIndexCount ?? segmentedIndexCount(segments),
      tier: this._qualityTier,
    };
  }

  setQualityTier(tier) {
    const t = tier === 'medium' || tier === 'low' ? tier : 'high';
    if (t === this._qualityTier || !this.layerBatches) {
      this._qualityTier = t;
      return this._qualityTier;
    }
    this._qualityTier = t;
    for (let i = 0; i < this.layerBatches.length; i++) {
      const batch = this.layerBatches[i];
      const tb = batch.tierBuffers && batch.tierBuffers[t];
      if (!tb) continue;
      if (batch.dynamicBufferOwner) {
        for (let bindingIndex = 0; bindingIndex < RCS_DYNAMIC_ATTRIBUTE_KEYS.length; bindingIndex++) {
          const key = RCS_DYNAMIC_ATTRIBUTE_KEYS[bindingIndex];
          replaceDynamicBufferAttribute(
            batch.dynamicBufferOwner,
            bindingIndex,
            tb.attrs[key],
            `rcs-quality-tier:${t}`,
          );
        }
      }
      batch.mesh.geometry = tb.geo;
      batch.offset = tb.offset;
      batch.axisScale = tb.axisScale;
      batch.params = tb.params;
      batch.dynamics = tb.dynamics;
      batch.color = tb.color;
      batch.warmth = tb.warmth;
      batch.attrs = tb.attrs;
      if (batch.dynamicBufferOwner) commitDynamicBufferOwner(batch.dynamicBufferOwner, 0);
      else batch.mesh.count = 0;
      batch.writeCount = 0;
    }
    return this._qualityTier;
  }

  _initThree(THREE, opts) {
    const materialFactory = opts.materialFactory || createFlowFlipbookMaterial;
    this.group = new THREE.Group();
    this.group.name = `rcs-system:${this.recipe.id}`;
    this.group.userData.rcsImpulse = true;
    this.layerBatches = [];
    const idn = this.recipe.identity.flowCharacter;
    const capacity = this.pool.maxImpulses;
    const initialTier = opts.qualityTier === 'medium' || opts.qualityTier === 'low'
      ? opts.qualityTier
      : 'high';
    this._qualityTier = initialTier;

    for (let li = 0; li < this.pool._layerCount; li++) {
      const role = this.pool._layerRole[li];
      const texId = this.pool._layerTextureId[li];
      const map = (texId && this._textures[texId]) || this._textures.default || null;
      const baseIntensity = this.pool._layerIntensity[li];
      const mat = materialFactory(THREE, {
        name: `rcs:${this.recipe.id}:${role}`,
        role,
        // The family's impulse construction — collar hold and overpressure-head travel, so a
        // vector drive's control jet snaps where an industrial one shoves.
        engineFamily: this.recipe.engineFamily,
        textureId: texId,
        map,
        blend: this.pool._layerBlend[li],
        softEdge: this.pool._layerSoftEdge[li],
        intensity: baseIntensity,
        opacity: this.pool._layerOpacity[li],
        flowSpeed: idn.baseFlow,
        noiseScale: idn.noiseScale,
        swirl: idn.swirl,
        fork: idn.fork,
        useFlipbook: false,
        impulseJet: true,
        coreWhitenessCap: this.recipe.accessibility?.reducedFlash?.coreWhitenessCap ?? 0.35,
        layerRole: LAYER_ROLE_PACK[role] ?? 0,
        minProjectedWidth: role === 'core' ? 0.08 : 0.095,
      });
      if (mat && typeof mat.then === 'function') {
        throw new TypeError('RCS materialFactory returned a Promise');
      }
      bindEnvelopeFromRecipe(mat, this.recipe);

      const tierBuffers = Object.create(null);
      for (let ti = 0; ti < RCS_QUALITY_TIERS.length; ti++) {
        const tier = RCS_QUALITY_TIERS[ti];
        const segs = resolveSegmentCount(this.recipe, tier);
        const geo = createSegmentedPlumeGeometry(THREE, segs);
        const offset = new Float32Array(capacity * 3);
        const axisScale = new Float32Array(capacity * 4);
        const params = new Float32Array(capacity * 4);
        const dynamics = new Float32Array(capacity * 4);
        const color = new Float32Array(capacity * 3);
        const warmth = new Float32Array(capacity);
        const instOffset = new THREE.InstancedBufferAttribute(offset, 3);
        const instAxis = new THREE.InstancedBufferAttribute(axisScale, 4);
        const instParams = new THREE.InstancedBufferAttribute(params, 4);
        const instDynamics = new THREE.InstancedBufferAttribute(dynamics, 4);
        const instColor = new THREE.InstancedBufferAttribute(color, 3);
        const instWarmth = new THREE.InstancedBufferAttribute(warmth, 1);
        geo.setAttribute('instanceOffset', instOffset);
        geo.setAttribute('instanceAxisScale', instAxis);
        geo.setAttribute('instanceParams', instParams);
        geo.setAttribute('instanceDynamics', instDynamics);
        geo.setAttribute('instanceColor', instColor);
        geo.setAttribute('instanceWarmth', instWarmth);
        tierBuffers[tier] = {
          geo, offset, axisScale, params, dynamics, color, warmth,
          attrs: { instOffset, instAxis, instParams, instDynamics, instColor, instWarmth },
          segments: segs,
        };
      }
      const active = tierBuffers[initialTier];
      const mesh = new THREE.InstancedMesh(active.geo, mat, capacity);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.name = `rcs-layer:${role}`;
      mesh.userData.spacefaceQualityTierGeometries = RCS_QUALITY_TIERS.map((tier) => tierBuffers[tier].geo);
      mesh.renderOrder = 30 + li;
      this.group.add(mesh);

      const uScratch = {
        time: 0,
        // Integrated fold clock (see plumeFoldField.js). A control jet runs at full chamber flow
        // for its whole short life, so its rate does not vary with a throttle it does not have.
        foldTime: 0,
        flowSpeed: idn.baseFlow,
        reducedMotion: false,
        reducedFlash: false,
        intensity: baseIntensity,
        opacity: this.pool._layerOpacity[li],
        softEdge: this.pool._layerSoftEdge[li],
      };

      this.layerBatches.push({
        role,
        layerIndex: li,
        mesh,
        material: mat,
        baseIntensity,
        offset: active.offset,
        axisScale: active.axisScale,
        params: active.params,
        dynamics: active.dynamics,
        color: active.color,
        warmth: active.warmth,
        attrs: active.attrs,
        tierBuffers,
        capacity,
        writeCount: 0,
        dynamicBufferOwner: null,
        uScratch,
      });
    }
  }

  bindDynamicBuffers(scene) {
    if (!scene || !this.layerBatches) return 0;
    let bound = 0;
    for (let batchIndex = 0; batchIndex < this.layerBatches.length; batchIndex++) {
      const batch = this.layerBatches[batchIndex];
      if (batch.dynamicBufferOwner) {
        bound++;
        continue;
      }
      for (let bindingIndex = 0; bindingIndex < RCS_DYNAMIC_ATTRIBUTE_KEYS.length; bindingIndex++) {
        const attr = batch.attrs[RCS_DYNAMIC_ATTRIBUTE_KEYS[bindingIndex]];
        if (attr && typeof attr.clearUpdateRanges === 'function') attr.clearUpdateRanges();
      }
      // Dormant tiers too: a tier swapped away from keeps its fallback-staged range, and
      // replaceDynamicBufferAttribute throws on pre-existing ranges when it swaps back.
      // Clearing loses nothing — the owner force-fulls the whole array on swap.
      for (let tierIndex = 0; tierIndex < RCS_QUALITY_TIERS.length; tierIndex++) {
        const tierAttrs = batch.tierBuffers && batch.tierBuffers[RCS_QUALITY_TIERS[tierIndex]]?.attrs;
        if (!tierAttrs) continue;
        for (let bindingIndex = 0; bindingIndex < RCS_DYNAMIC_ATTRIBUTE_KEYS.length; bindingIndex++) {
          const attr = tierAttrs[RCS_DYNAMIC_ATTRIBUTE_KEYS[bindingIndex]];
          if (attr && typeof attr.clearUpdateRanges === 'function') attr.clearUpdateRanges();
        }
      }
      batch.dynamicBufferOwner = registerDynamicBufferOwner(scene, {
        id: `rcs-impulse:${this.recipe.id}:${batch.role}`,
        mesh: batch.mesh,
        attributes: RCS_DYNAMIC_ATTRIBUTE_KEYS.map((key) => ({
          name: key,
          attribute: batch.attrs[key],
        })),
      });
      if (batch.dynamicBufferOwner) bound++;
    }
    return bound;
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

    // Event lights: begin → write each impulse → finalize (counts always correct)
    this.eventLights.beginFrame();
    for (let i = 0; i < this.pool.maxImpulses; i++) {
      const imp = this.pool.impulses[i];
      if (!imp.alive) continue;
      const env = sampleImpulseEnvelope(imp.age, this.pool._timing) * imp.strength;
      if (env <= 0.02) continue;
      this.eventLights.writeRcs(imp.origin, env, result.presentation.eventLightScale);
    }
    this.eventLights.finalize();

    if (this.layerBatches && !this._disposed) {
      const motionScale = this.recipe.accessibility?.reducedMotion?.flowSpeedScale ?? 0.08;
      const baseFlow = this.recipe.identity.flowCharacter.baseFlow
        * (flags.reducedMotion ? motionScale : 1);
      for (let b = 0; b < this.layerBatches.length; b++) {
        const batch = this.layerBatches[b];
        assertDynamicBufferOwnerWritable(batch.dynamicBufferOwner);
        batch.writeCount = 0;
      }
      for (let i = 0; i < result.activeSlotCount; i++) {
        const s = this.pool.slots[i];
        const batch = this.layerBatches[s.layerIndex];
        if (!batch) continue;
        const w = batch.writeCount;
        if (w >= batch.capacity) continue;
        const o = w * 3;
        const a = w * 4;
        batch.offset[o] = s.offset[0];
        batch.offset[o + 1] = s.offset[1];
        batch.offset[o + 2] = s.offset[2];
        batch.axisScale[a] = s.axis[0];
        batch.axisScale[a + 1] = s.axis[1];
        batch.axisScale[a + 2] = s.axis[2];
        batch.axisScale[a + 3] = s.length;
        batch.params[a] = s.width;
        batch.params[a + 1] = s.envelope;
        batch.params[a + 2] = s.phase;
        // params.w carries the boost blend on a continuous drive. An impulse jet has no boost, so
        // it carries this impulse's own pulse clock instead; the fragment splits the two on
        // uImpulseJet so neither path can read the other's number.
        batch.params[a + 3] = s.pulse != null ? s.pulse : 0;
        if (batch.dynamics) {
          batch.dynamics[a] = baseFlow;
          batch.dynamics[a + 1] = 0.5;
          batch.dynamics[a + 2] = 0.9;
          batch.dynamics[a + 3] = 1.0;
        }
        batch.color[o] = s.color[0];
        batch.color[o + 1] = s.color[1];
        batch.color[o + 2] = s.color[2];
        batch.warmth[w] = s.warmth || 0;
        for (let bindingIndex = 0; bindingIndex < RCS_DYNAMIC_ATTRIBUTE_KEYS.length; bindingIndex++) {
          markDynamicBufferItems(batch.dynamicBufferOwner, bindingIndex, w);
        }
        batch.writeCount = w + 1;
      }
      const intensityScale = result.presentation.intensityScale;
      for (let b = 0; b < this.layerBatches.length; b++) {
        const batch = this.layerBatches[b];
        if (batch.dynamicBufferOwner) {
          commitDynamicBufferOwner(batch.dynamicBufferOwner, batch.writeCount);
        } else {
          // Fallback: publish only the packed prefix [0, writeCount).
          for (let bindingIndex = 0; bindingIndex < RCS_DYNAMIC_ATTRIBUTE_KEYS.length; bindingIndex++) {
            const attr = batch.attrs[RCS_DYNAMIC_ATTRIBUTE_KEYS[bindingIndex]];
            if (!attr) continue;
            attr.clearUpdateRanges();
            if (batch.writeCount > 0) { attr.addUpdateRange(0, batch.writeCount * attr.itemSize); attr.needsUpdate = true; }
          }
          batch.mesh.count = batch.writeCount;
        }
        batch.mesh.visible = batch.writeCount > 0;
        const u = batch.uScratch;
        u.time = this._time;
        u.foldTime += (dt || 0) * foldClockRate(1, 0, !!flags.reducedMotion);
        if (u.foldTime > 4096) u.foldTime -= 4096;
        u.flowSpeed = baseFlow;
        u.reducedMotion = !!flags.reducedMotion;
        u.reducedFlash = !!flags.reducedFlash;
        const reducedFlashGain = flags.reducedFlash
          ? (this.recipe.accessibility?.reducedFlash?.roleIntensityGain?.[batch.role] ?? 1)
          : 1;
        const reducedMotionGain = flags.reducedMotion
          ? (this.recipe.accessibility?.reducedMotion?.roleIntensityGain?.[batch.role] ?? 1)
          : 1;
        u.intensity = batch.baseIntensity * intensityScale * reducedFlashGain * reducedMotionGain;
        const opacityGain = flags.reducedMotion
          ? (this.recipe.accessibility?.reducedMotion?.roleOpacityGain?.[batch.role] ?? 1)
          : 1;
        u.opacity = Math.min(1, this.pool._layerOpacity[batch.layerIndex] * opacityGain);
        u.softEdge = this.pool._layerSoftEdge[batch.layerIndex];
        setMaterialUniforms(batch.material, u);
      }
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
    this.eventLights.reset();
    if (this.layerBatches) {
      for (let b = 0; b < this.layerBatches.length; b++) {
        const batch = this.layerBatches[b];
        batch.writeCount = 0;
        if (batch.mesh) {
          if (batch.dynamicBufferOwner) commitDynamicBufferOwner(batch.dynamicBufferOwner, 0);
          else batch.mesh.count = 0;
          batch.mesh.visible = false;
        }
      }
    }
    if (this.group) this.group.visible = false;
    this._time = 0;
  }

  destroy() {
    this.reset();
  }

  /** Publish active and dormant quality-tier resources owned by this impulse batch. */
  contextLossResources() {
    const resources = [];
    const seen = new Set();
    const add = (resource) => {
      if (!resource || typeof resource !== 'object' || seen.has(resource)) return;
      seen.add(resource);
      resources.push(resource);
    };
    add(this.group);
    for (const batch of this.layerBatches || []) {
      add(batch.mesh);
      add(batch.material);
      for (const tier of RCS_QUALITY_TIERS) add(batch.tierBuffers?.[tier]?.geo);
    }
    for (const texture of Object.values(this._textures || {})) {
      if (texture?.isTexture) add(texture);
    }
    return resources;
  }

  dispose() {
    if (this._disposed) return;
    this.reset();
    if (this.layerBatches) {
      for (let i = 0; i < this.layerBatches.length; i++) {
        const b = this.layerBatches[i];
        unregisterDynamicBufferOwner(b.dynamicBufferOwner);
        b.dynamicBufferOwner = null;
        if (b.tierBuffers) {
          for (let ti = 0; ti < RCS_QUALITY_TIERS.length; ti++) {
            const tb = b.tierBuffers[RCS_QUALITY_TIERS[ti]];
            if (tb?.geo?.dispose) tb.geo.dispose();
          }
        } else if (b.mesh?.geometry?.dispose) {
          b.mesh.geometry.dispose();
        }
        if (b.material?.dispose) b.material.dispose();
        b.mesh = null;
        b.material = null;
      }
    }
    this._disposed = true;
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
