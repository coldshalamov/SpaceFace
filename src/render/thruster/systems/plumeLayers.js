// Both main exhaust and steering jets use one instanced mesh and one dense upload
// per material layer. Their pools own the distinct simulation and visual timing.
import {
  createFlowFlipbookMaterial,
  LAYER_ROLE_PACK,
  bindEnvelopeFromRecipe,
} from '../materials/flowFlipbookMaterial.js';
import { resolveEnvelopeParams } from '../geometry/axialWidthEnvelope.js';
import { foldClockRate } from '../materials/plumeFoldField.js';
import {
  createSegmentedPlumeGeometry,
  resolveSegmentCount,
  segmentedVertexCount,
  segmentedIndexCount,
} from '../geometry/segmentedPlumeGeometry.js';
import { EventLightPool } from './eventLight.js';
import {
  assertDynamicBufferOwnerWritable,
  commitDynamicBufferOwner,
  markDynamicBufferItems,
  publishDynamicPrefix,
  registerDynamicBufferOwner,
  replaceDynamicBufferAttribute,
  unregisterDynamicBufferOwner,
} from '../../dynamicBufferRanges.js';

const QUALITY_TIERS = ['high', 'medium', 'low'];
const RCS_INSTANCE_STRIDE = 19;
const PLUME_INSTANCE_STRIDE = 21;
const PLUME_OFFSET_OFFSET = 0;
const PLUME_AXIS_SCALE_OFFSET = 3;
const PLUME_PARAMS_OFFSET = 7;
const PLUME_DYNAMICS_OFFSET = 11;
const PLUME_COLOR_OFFSET = 15;
const PLUME_SPIN_OFFSET = 18;

// Capture tools read a single channel at a time. Snapshot the active tier on
// demand instead of mirroring all 21 floats into seven more arrays per tier.
function plumeColumn(attribute) {
  const { array, stride } = attribute.data;
  const size = attribute.itemSize;
  const column = new Float32Array(array.length / stride * size);
  let write = 0;
  for (let row = attribute.offset; row < array.length; row += stride) {
    for (let i = 0; i < size; i++) column[write++] = array[row + i];
  }
  return column;
}

export class PlumeLayers {
  constructor(THREE, recipe, opts, pool, impulse) {
    this.THREE = THREE;
    this.recipe = recipe;
    this.pool = pool;
    this._impulse = impulse;
    this.eventLights = new EventLightPool(recipe, { maxLights: opts.maxEventLights ?? (impulse ? 8 : 4) });
    this.group = null;
    this.layerBatches = null;
    this._time = 0;
    this._a11y = opts.a11y || pool._emptyA11y;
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

  /**
   * Switch quality tier geometry without per-frame allocation.
   * Uses prebuilt complete meshes — never a truncated partial plane.
   */
  setQualityTier(tier) {
    const t = tier === 'medium' || tier === 'low' ? tier : 'high';
    if (t === this._qualityTier || !this.layerBatches) {
      this._qualityTier = t;
      return this._qualityTier;
    }
    this._qualityTier = t;
    for (let i = 0; i < this.layerBatches.length; i++) {
      const batch = this.layerBatches[i];
      const tb = batch.tierBuffers[t];
      if (!tb) continue;
      if (batch.dynamicBufferOwner) {
        replaceDynamicBufferAttribute(
          batch.dynamicBufferOwner,
          0,
          tb.backing,
          `${this._impulse ? 'rcs' : 'plume'}-quality-tier:${t}`,
        );
      }
      batch.mesh.geometry = tb.geo;
      batch.backing = tb.backing;
      batch.attrs = tb.attrs;
      if (batch.dynamicBufferOwner) commitDynamicBufferOwner(batch.dynamicBufferOwner, 0);
      else batch.mesh.count = 0;
      batch.writeCount = 0;
    }
    return this._qualityTier;
  }

  _initThree(THREE, opts) {
    const materialFactory = opts.materialFactory || createFlowFlipbookMaterial;
    if (typeof materialFactory !== 'function') {
      throw new TypeError('materialFactory must be a synchronous function');
    }

    this.group = new THREE.Group();
    const impulse = this._impulse;
    const name = impulse ? 'rcs' : 'plume';
    this.group.name = `${name}-system:${this.recipe.id}`;
    if (impulse) {
      this.group.userData.rcsImpulse = true;
    } else {
      this.group.userData.continuousPlume = true;
      this.group.userData.recipeId = this.recipe.id;
      this.envelopeParams = resolveEnvelopeParams(this.recipe);
      this.group.userData.axialEnvelope = this.envelopeParams;
      this.group.userData.usesSharedAxialEnvelope = true;
      this.group.userData.segmentCounts = {
        high: resolveSegmentCount(this.recipe, 'high'),
        medium: resolveSegmentCount(this.recipe, 'medium'),
        low: resolveSegmentCount(this.recipe, 'low'),
      };
    }
    const capacity = impulse ? this.pool.maxImpulses : this.pool.maxSockets;
    const stride = impulse ? RCS_INSTANCE_STRIDE : PLUME_INSTANCE_STRIDE;
    this.layerBatches = [];
    // All layers see one integrated clock and the same family drive fallbacks.
    // Recipe constants and layer-specific gains stay on their own materials.
    this._driveUniforms = {
      uTime: { value: 0 }, uFoldTime: { value: 0 },
      uTurbulence: { value: 0.7 }, uCoreSheath: { value: 0.8 },
      uDissipation: { value: 1 }, uBoostBlend: { value: 0 },
      uReducedMotion: { value: 0 }, uReducedFlash: { value: 0 },
    };
    const idn = this.recipe.identity?.flowCharacter || {};
    const initialTier = opts.qualityTier === 'medium' || opts.qualityTier === 'low'
      ? opts.qualityTier
      : 'high';
    this._qualityTier = initialTier;

    for (let li = 0; li < this.pool._layerCount; li++) {
      const role = this.pool._layerRole[li];
      const texId = this.pool._layerTextureId[li];
      const map = (texId && this._textures[texId]) || this._textures.default || null;
      const isDistort = role === 'distortion';
      const baseIntensity = this.pool._layerIntensity[li];
      const mat = materialFactory(THREE, {
        name: `${name}:${this.recipe.id}:${role}`,
        role,
        // How this drive is built (familyConstruction.js): sheet count, crease sharpness, mouth,
        // compression, reach spread. Resolved once per material, never touched per frame.
        engineFamily: this.recipe.engineFamily,
        textureId: texId,
        map,
        blend: this.pool._layerBlend[li],
        softEdge: this.pool._layerSoftEdge[li],
        intensity: baseIntensity,
        opacity: this.pool._layerOpacity[li],
        noiseScale: idn.noiseScale ?? 1.5,
        swirl: idn.swirl ?? 0.45,
        fork: idn.fork ?? 0.4,
        coreWhitenessCap: this.recipe.accessibility?.reducedFlash?.coreWhitenessCap ?? 0.35,
        layerRole: LAYER_ROLE_PACK[role] ?? 0,
        ...(impulse ? {
          flowSpeed: idn.baseFlow,
          useFlipbook: false,
          impulseJet: true,
          minProjectedWidth: role === 'core' ? 0.08 : 0.095,
        } : {
          flowSpeed: (idn.baseFlow ?? 2.6) * (this.pool._layerScroll[li] / 2.6),
          useFlipbook: !!this.pool._layerFlipbook[li],
          flipbookCols: this.pool._layerFlipCols[li],
          flipbookRows: this.pool._layerFlipRows[li],
          flipbookFps: this.pool._layerFlipFps[li],
          distortion: isDistort,
          distortEnabled: isDistort && opts.distortionEnabled !== false,
          distortStrength: opts.distortStrength ?? 0.35,
          minProjectedWidth: role === 'core' ? 0.065 : role === 'inner' ? 0.075 : 0.085,
        }),
      });
      if (mat && typeof mat.then === 'function') throw new TypeError('materialFactory returned a Promise');
      bindEnvelopeFromRecipe(mat, this.recipe);

      const tierBuffers = Object.create(null);
      for (const tier of QUALITY_TIERS) {
        const segments = resolveSegmentCount(this.recipe, tier);
        const geo = createSegmentedPlumeGeometry(THREE, segments);
        const backing = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * stride), stride);
        const channel = (name, size, offset) => {
          const attr = new THREE.InterleavedBufferAttribute(backing, size, offset);
          geo.setAttribute(name, attr);
          return attr;
        };
        // The first 18 floats have the same layout. Only continuous jets spin.
        const attrs = {
          instOffset: channel('instanceOffset', 3, PLUME_OFFSET_OFFSET),
          instAxis: channel('instanceAxisScale', 4, PLUME_AXIS_SCALE_OFFSET),
          instParams: channel('instanceParams', 4, PLUME_PARAMS_OFFSET),
          instDynamics: channel('instanceDynamics', 4, PLUME_DYNAMICS_OFFSET),
          instColor: channel('instanceColor', 3, PLUME_COLOR_OFFSET),
          instSpin: impulse ? null : channel('instanceSpin', 2, PLUME_SPIN_OFFSET),
          instWarmth: channel('instanceWarmth', 1, stride - 1),
        };
        tierBuffers[tier] = { geo, backing, attrs, segments };
      }
      const active = tierBuffers[initialTier];
      let mesh;
      if (THREE.InstancedMesh) {
        mesh = new THREE.InstancedMesh(active.geo, mat, capacity);
        mesh.count = 0;
      } else {
        mesh = new THREE.Mesh(active.geo, mat);
        mesh.count = 0;
      }
      mesh.frustumCulled = false;
      mesh.name = `${name}-layer:${role}`;
      if (!impulse) mesh.__sfDriveSlots = new Array(capacity);
      mesh.userData.spacefaceQualityTierGeometries = QUALITY_TIERS.map((tier) => tierBuffers[tier].geo);
      mesh.renderOrder = (impulse ? 30 : 20) + li;
      mesh.visible = impulse || this.pool._layerEnabled[li] === 1;
      this.group.add(mesh);

      if (mat?.uniforms) Object.assign(mat.uniforms, this._driveUniforms);
      this.layerBatches.push({
        role,
        layerIndex: li,
        mesh,
        material: mat,
        baseIntensity,
        get offset() { return plumeColumn(this.attrs.instOffset); },
        get axisScale() { return plumeColumn(this.attrs.instAxis); },
        get params() { return plumeColumn(this.attrs.instParams); },
        get dynamics() { return plumeColumn(this.attrs.instDynamics); },
        get color() { return plumeColumn(this.attrs.instColor); },
        get spin() { return this.attrs.instSpin && plumeColumn(this.attrs.instSpin); },
        get warmth() { return plumeColumn(this.attrs.instWarmth); },
        backing: active.backing,
        attrs: active.attrs,
        tierBuffers,
        capacity,
        writeCount: 0,
        dynamicBufferOwner: null,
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
      // A direct draw can leave ranges on a dormant tier. Registration and
      // replacement each require clean ranges and force their own initial upload.
      for (const tier of QUALITY_TIERS) batch.tierBuffers[tier].backing.clearUpdateRanges();
      const kind = this._impulse ? 'rcs-impulse' : 'continuous-plume';
      batch.dynamicBufferOwner = registerDynamicBufferOwner(scene, {
        id: `${kind}:${this.recipe.id}:${batch.role}`,
        mesh: batch.mesh,
        attributes: [{ name: 'instances', attribute: batch.backing }],
      });
      if (batch.dynamicBufferOwner) bound++;
    }
    return bound;
  }

  _publishLayers(result, a11y, dt) {
    const impulse = this._impulse;
    const n = impulse ? result.activeSlotCount : result.activeCount;
    const stride = impulse ? RCS_INSTANCE_STRIDE : PLUME_INSTANCE_STRIDE;
    const reducedFlash = a11y.reducedFlash ? this.recipe.accessibility?.reducedFlash : null;
    const reducedMotion = a11y.reducedMotion ? this.recipe.accessibility?.reducedMotion : null;
    const baseFlow = impulse ? this.recipe.identity.flowCharacter.baseFlow
      * (a11y.reducedMotion ? (reducedMotion?.flowSpeedScale ?? 0.08) : 1) : 0;
    for (let b = 0; b < this.layerBatches.length; b++) {
      const batch = this.layerBatches[b];
      assertDynamicBufferOwnerWritable(batch.dynamicBufferOwner);
      batch.writeCount = 0;
    }

    for (let i = 0; i < n; i++) {
      const s = this.pool.slots[i];
      const batch = this.layerBatches[s.layerIndex];
      if (!batch) continue;
      const w = batch.writeCount;
      if (w >= batch.capacity) continue;
      if (!impulse) batch.mesh.__sfDriveSlots[w] = s;
      const p = w * stride;
      const packed = batch.backing.array;
      packed[p + PLUME_OFFSET_OFFSET] = s.offset[0];
      packed[p + PLUME_OFFSET_OFFSET + 1] = s.offset[1];
      packed[p + PLUME_OFFSET_OFFSET + 2] = s.offset[2];
      packed[p + PLUME_AXIS_SCALE_OFFSET] = s.axis[0];
      packed[p + PLUME_AXIS_SCALE_OFFSET + 1] = s.axis[1];
      packed[p + PLUME_AXIS_SCALE_OFFSET + 2] = s.axis[2];
      packed[p + PLUME_AXIS_SCALE_OFFSET + 3] = s.length;
      packed[p + PLUME_PARAMS_OFFSET] = s.width;
      packed[p + PLUME_PARAMS_OFFSET + 1] = impulse ? s.envelope : s.throttle;
      packed[p + PLUME_PARAMS_OFFSET + 2] = s.phase;
      // A control jet has its own pulse clock, so rapid taps have separate heads.
      packed[p + PLUME_PARAMS_OFFSET + 3] = (impulse ? s.pulse : s.boostBlend) ?? 0;
      packed[p + PLUME_DYNAMICS_OFFSET] = impulse ? baseFlow : s.flowSpeed ?? 1;
      packed[p + PLUME_DYNAMICS_OFFSET + 1] = impulse ? 0.5 : s.turbulence ?? 0.5;
      packed[p + PLUME_DYNAMICS_OFFSET + 2] = impulse ? 0.9 : s.coreSheath ?? 0.8;
      packed[p + PLUME_DYNAMICS_OFFSET + 3] = impulse ? 1 : s.dissipation ?? 1;
      packed[p + PLUME_COLOR_OFFSET] = s.color[0];
      packed[p + PLUME_COLOR_OFFSET + 1] = s.color[1];
      packed[p + PLUME_COLOR_OFFSET + 2] = s.color[2];
      if (!impulse) {
        packed[p + PLUME_SPIN_OFFSET] = s.spinAmp || 0;
        packed[p + PLUME_SPIN_OFFSET + 1] = s.spinPhase || 0;
      }
      packed[p + stride - 1] = s.warmth || 0;
      batch.writeCount = w + 1;
    }

    const shared = this._driveUniforms;
    shared.uTime.value = this._time;
    // Integrate rather than rescaling time when spooling. Control jets run
    // at full chamber flow. Wrap on a whole period for long-session precision.
    shared.uFoldTime.value += dt * foldClockRate(
      impulse ? 1 : result.drive, impulse ? 0 : result.boostBlend, !!a11y.reducedMotion,
    );
    if (shared.uFoldTime.value > 4096) shared.uFoldTime.value -= 4096;
    if (!impulse) {
      shared.uTurbulence.value = result.sample.turbulence;
      shared.uCoreSheath.value = result.sample.coreSheathBalance;
      shared.uDissipation.value = result.sample.dissipation;
      shared.uBoostBlend.value = result.boostBlend;
    }
    shared.uReducedMotion.value = a11y.reducedMotion ? 1 : 0;
    shared.uReducedFlash.value = a11y.reducedFlash ? 1 : 0;
    const intensityScale = result.presentation.intensityScale;
    const softBoost = impulse ? 0 : result.presentation.softEdgeBoost;
    for (let b = 0; b < this.layerBatches.length; b++) {
      const batch = this.layerBatches[b];
      if (batch.dynamicBufferOwner) {
        // Writes are a dense prefix. Publish it once, including when a family shrinks.
        if (batch.writeCount) markDynamicBufferItems(batch.dynamicBufferOwner, 0, 0, batch.writeCount);
        commitDynamicBufferOwner(batch.dynamicBufferOwner, batch.writeCount);
      } else {
        batch.backing.clearUpdateRanges();
        publishDynamicPrefix(batch.backing, batch.writeCount);
        batch.mesh.count = batch.writeCount;
      }
      batch.mesh.visible = batch.writeCount > 0 && this.pool._layerEnabled[batch.layerIndex] === 1;

      const li = batch.layerIndex;
      const u = batch.material?.uniforms;
      if (!u) continue;
      if (u.uFlowSpeed) u.uFlowSpeed.value = impulse ? baseFlow : result.sample.flowSpeed * (this.pool._layerScroll[li] / 2.4);
      if (u.uSoftEdge) u.uSoftEdge.value = this.pool._layerSoftEdge[li] + softBoost;
      if (u.uIntensity) u.uIntensity.value = batch.baseIntensity * intensityScale
        * (reducedFlash?.roleIntensityGain?.[batch.role] ?? 1)
        * (reducedMotion?.roleIntensityGain?.[batch.role] ?? 1);
      if (u.uOpacity) u.uOpacity.value = Math.min(1,
        this.pool._layerOpacity[li] * (reducedMotion?.roleOpacityGain?.[batch.role] ?? 1));
      if (u.uDistortEnabled) u.uDistortEnabled.value = batch.role === 'distortion' && !a11y.reducedMotion ? 1 : 0;
    }
  }

  _resetLayers() {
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

  /** Alias for reset + mark inactive. */
  destroy() {
    this.reset();
  }

  /**
   * Publish every resource this owner disposes, including quality tiers kept off the active mesh.
   * The dormant tiers are still renderer-owned and can retain the lost generation's listeners.
   */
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
      for (const tier of QUALITY_TIERS) add(batch.tierBuffers?.[tier]?.geo);
    }
    for (const texture of Object.values(this._textures || {})) {
      if (texture?.isTexture) add(texture);
    }
    return resources;
  }

  /**
   * Dispose owned GPU resources once. Idempotent.
   */
  dispose() {
    if (this._disposed) return;
    this.reset();
    if (this.layerBatches) {
      for (let i = 0; i < this.layerBatches.length; i++) {
        const b = this.layerBatches[i];
        unregisterDynamicBufferOwner(b.dynamicBufferOwner);
        b.dynamicBufferOwner = null;
        if (b.tierBuffers) {
          for (let ti = 0; ti < QUALITY_TIERS.length; ti++) {
            const tb = b.tierBuffers[QUALITY_TIERS[ti]];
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
}
