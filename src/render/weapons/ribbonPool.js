import * as THREE from 'three';
import { createBufferPublisher } from '../dynamicBufferRanges.js';
import { CHASE_CAMERA_FOV_DEG, CHASE_CAMERA_VIEWPORT_HEIGHT, tanHalfFov } from './pixelFloor.js';
import { RIBBON_PROFILE, ribbonProfileForWidth } from './recipes.js';
import { weaponEffectSeed } from './energyBoltPool.js';
import { VFX_BUDGET } from '../vfx/vfxBudget.js';

export { RIBBON_PROFILE, ribbonProfileForWidth };

export const WEAPON_RIBBON_CAPACITY = 256;
export const WEAPON_RIBBON_SEGMENTS = 24;

/** Screen floor for a wake, measured on the PROJECTED sheet so foreshortening cannot erase it. */
export const RIBBON_MIN_PIXELS = 1.7;
/**
 * A wake is a short line behind the round, not the whole flight. History still stores the path
 * the round flew (the frame-truth pin reads that). Vertices past this arc length are not drawn.
 */
export const WAKE_VISIBLE_ARC_WU = 42;
// Closed cross-sections make energy occupy depth at every view. The ninth vertex closes UVs.
export const WEAPON_WAKE_SECTION_VERTICES = 9;
const SECTION = WEAPON_WAKE_SECTION_VERTICES;
// Unwound profiles share the same section at every history point. Retain doubles
// here so the final Float32 writes match the original Math.sin/cos evaluation.
const SECTION_ANGLES = new Float64Array(SECTION);
const SECTION_SIN = new Float64Array(SECTION);
const SECTION_COS = new Float64Array(SECTION);
for (let k = 0; k < SECTION; k++) {
  const angle = k / (SECTION - 1) * Math.PI * 2;
  SECTION_ANGLES[k] = angle;
  SECTION_SIN[k] = Math.sin(angle);
  SECTION_COS[k] = Math.cos(angle);
}

const RIBBON_VERT = /* glsl */`
  attribute float aAlpha;
  attribute vec3 aColor;
  attribute vec3 aRibNormal;
  attribute vec4 aShape;
  varying float vAlpha;
  varying vec3 vColor;
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vViewW;
  varying vec4 vShape;
  void main() {
    vAlpha = aAlpha;
    vColor = aColor;
    vUv = uv;
    vShape = aShape;
    vNormalW = aRibNormal;
    vViewW = cameraPosition - position;
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  }
`;

const RIBBON_FRAG = /* glsl */`
  precision highp float;
  varying float vAlpha;
  varying vec3 vColor;
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vViewW;
  varying vec4 vShape;
  uniform float uIntensity;
  uniform float uGrazeGain;
  uniform float uModulation;

  // Average subpixel periodic detail instead of aliasing it into stationary pixels.
  float ribbonWave(float phase) {
    return sin(phase) * (1.0-smoothstep(0.7,3.14159,fwidth(phase)));
  }
  float ribbonStrand(float distance, float width) {
    float resolved=max(width,fwidth(distance));
    return exp(-pow(distance/resolved,2.0))*width/resolved;
  }

  void main() {
    if (vAlpha <= 0.002) discard;
    float angle = vUv.y * 6.2831853;
    float along = vUv.x;
    float id = vShape.x;
    float arc = vShape.y;
    float phase = vShape.z;
    float flow = vShape.w * (0.88 + 0.24 * fract(phase * 4.19));
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(vViewW);
    float facing = clamp(abs(dot(N, V)), 0.0, 1.0);
    float depth = mix(0.58, 1.0, smoothstep(0.02, 0.7, facing));
    float edgeOn = 1.0 - facing;
    float body;
    float hot;
    if (id < 0.5) {
      // CORD: a compact ballistic pressure tube with traveling compression collars.
      hot = pow(0.5 + 0.5 * ribbonWave(arc * 2.6 - flow * 38.0 + phase), 3.0);
      body = 0.32 + hot * 0.64;
    } else if (id < 1.5) {
      // BRAID: broad circulating plasma. Dark channels convect around a luminous body,
      // while two hot folds overtake one another instead of blinking beads on a line.
      float coil = angle * 2.0 + arc * 0.65 - flow * 9.0 + phase;
      float fold = 0.5 + 0.5 * ribbonWave(coil + ribbonWave(arc * 0.22 - flow * 3.0));
      hot = pow(fold, 3.0);
      body = 0.38 + 0.76 * fold;
    } else if (id < 2.5) {
      // FORK: two broad electrical lobes separated by a migrating dark seam.
      float split = cos(angle * 2.0 + ribbonWave(arc * 0.4 - flow * 7.0) * 0.6);
      float branch = smoothstep(-0.22, 0.48, split);
      hot = branch * (0.55 + 0.45 * ribbonWave(arc * 1.9 - flow * 15.0 + phase));
      body = 0.10 + branch * 0.92;
    } else if (id < 3.5) {
      // SHEET: rolled motor exhaust, a cooler underside and incandescent crest.
      float roll = 0.5 + 0.5 * ribbonWave(angle + arc * 0.48 - flow * 5.0 + phase);
      hot = roll * roll * (1.0 - along * 0.6);
      body = 0.28 + roll * 0.64;
    } else {
      // FILAMENT: restrained coherent afterimage for the accepted starter pulse.
      hot = pow(max(0.0, facing), 3.0);
      body = 0.22 + 0.48 * hot;
    }
    // Reduced flash removes modulation, not the moving material's footprint or body.
    body = mix(0.68, body, uModulation);
    float coverage = smoothstep(0.0, max(.01, fwidth(facing)), facing);
    float a = body * depth * vAlpha * mix(.45,1.0,coverage);
    if (a <= 0.003) discard;
    bool special = id > 0.5 && id < 3.5;
    // Premultiplied transmission retains darker channels when front/back surfaces overlap.
    // Compact ballistic/starter wakes remain purely additive (zero extinction alpha).
    vec3 c = special ? vColor * (0.32 + hot * 1.6) + vec3(1.0) * pow(hot,4.0) * 0.35
      : mix(vColor, vec3(1.0), clamp(hot, 0.0, 1.0) * (0.12 + 0.22 * edgeOn));
    if(id>2.5&&id<3.5){
      // Spent motor gas keeps the colour of carried combustion, not the white ignition
      // core. The hot nozzle is a separate 3D owner at the missile's current rear. The crest
      // takes the wake's own faction hue (vColor runs head->tail: core at the nozzle, sheath
      // down the spent gas), so a hostile motor never gains a blue-white or fixed-brown tail.
      c=vColor*(.22+hot*.86)+vColor*pow(hot,4.0)*.24;
    }
    a = min(a * (special ? 0.62 : 1.0), 0.88);
    gl_FragColor = vec4(c * a * uIntensity, special ? a : 0.0);
  }
`;

export class WeaponRibbonPool {
  constructor(scene, options = {}) {
    this.capacity = Math.max(1, options.capacity || WEAPON_RIBBON_CAPACITY);
    this.segments = Math.max(4, options.segments || WEAPON_RIBBON_SEGMENTS);
    this.sectionVertices = SECTION;
    const verts = this.capacity * this.segments * SECTION;
    const quads = this.capacity * (this.segments - 1) * (SECTION - 1);
    this.position = new Float32Array(verts * 3);
    this.color = new Float32Array(verts * 3);
    this.alpha = new Float32Array(verts);
    this.uv = new Float32Array(verts * 2);
    this.normal = new Float32Array(verts * 3);
    this.shape = new Float32Array(verts * 4);
    // Default pool fits Uint16; explicitly larger pools select their index width safely.
    const index = verts <= 65536 ? new Uint16Array(quads * 6) : new Uint32Array(quads * 6);
    let w = 0;
    for (let r = 0; r < this.capacity; r++) {
      const base = r * this.segments * SECTION;
      for (let s = 0; s < this.segments; s++) {
        for (let k = 0; k < SECTION; k++) {
          const v = base + s * SECTION + k;
          this.uv[v * 2] = s / (this.segments - 1);
          this.uv[v * 2 + 1] = k / (SECTION - 1);
          if (s < this.segments - 1 && k < SECTION - 1) {
            index[w++] = v; index[w++] = v + 1; index[w++] = v + SECTION;
            index[w++] = v + 1; index[w++] = v + SECTION + 1; index[w++] = v + SECTION;
          }
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.position, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.color, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', geo.attributes.color);
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aRibNormal', new THREE.BufferAttribute(this.normal, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aShape', new THREE.BufferAttribute(this.shape, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.setDrawRange(0, 0);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.material = new THREE.ShaderMaterial({
      // Geometry now absorbs the foreshortening, so the shader only keeps a modest residual
      // density lift for the edge-on read. Both together would over-brighten a grazing wake.
      uniforms: { uIntensity: { value: 1 }, uGrazeGain: { value: 1.35 }, uModulation: { value: 1 } },
      vertexShader: RIBBON_VERT,
      fragmentShader: RIBBON_FRAG,
      transparent: true,
      blending: THREE.NormalBlending,
      // Fragment output owns coverage once. Special volumes absorb between hot folds;
      // starter/ballistic profiles use zero extinction and retain additive light.
      premultipliedAlpha: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
      fog: false,
    });
    this.geometry = geo;
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.mesh.name = 'SF_WeaponRibbons';
    this.hist = new Float32Array(this.capacity * this.segments * 3);
    this.sampleAge = new Float32Array(this.capacity * this.segments);
    this.residual = new Float32Array(this.capacity);
    this.dirty = new Uint8Array(this.capacity);
    this.histLen = new Int32Array(this.capacity);
    this.width = new Float32Array(this.capacity);
    this.linger = new Float32Array(this.capacity);
    this.lingerAge = new Float32Array(this.capacity);
    this.profile = new Float32Array(this.capacity);
    this.phase = new Float32Array(this.capacity);
    this.age = new Float32Array(this.capacity);
    this.colHead = new Float32Array(this.capacity * 3);
    this.colTail = new Float32Array(this.capacity * 3);
    this.alive = new Uint8Array(this.capacity);
    this.entityIds = new Int32Array(this.capacity);
    this.entityIds.fill(-1);
    this.occupantGenerations = new Float64Array(this.capacity);
    this.worldEpochs = new Float64Array(this.capacity);
    this.byEntity = new Map();
    this._cursor = 0;
    this._spawnSerial = 0;
    this.live = 0;
    this._cHead = new THREE.Color();
    this._cTail = new THREE.Color();
    // Dead slots are zeroed exactly once. Before this, every idle slot in the 256-wide pool
    // rewrote and re-uploaded its vertices on every active frame.
    this.drawSlots = new Int32Array(this.capacity);
    this.drawSlots.fill(-1);
    this._spanMin = Infinity;
    this._spanMax = -Infinity;
    this._dynamicAttributes = [
      geo.attributes.position,
      geo.attributes.color,
      geo.attributes.aAlpha,
      geo.attributes.aRibNormal,
      geo.attributes.aShape,
    ];
    this._publishers = this._dynamicAttributes.map(attribute => createBufferPublisher(attribute));
    this.uploadedBytesLastFrame = 0;
    this._fovDeg = CHASE_CAMERA_FOV_DEG;
    this._viewportHeight = CHASE_CAMERA_VIEWPORT_HEIGHT;
    this._budgetActive = false;
    if (scene) scene.add(this.mesh);
  }

  /** Integrated-GPU / low-preset wake cap & arc budget (fixed per preset). */
  setBudgetActive(active) {
    this._budgetActive = !!active;
  }

  /** Optional exactness for the projected width floor; the chase defaults stand in otherwise. */
  setCamera(camera, viewportHeight) {
    if (camera && Number.isFinite(camera.fov)) this._fovDeg = camera.fov;
    if (Number.isFinite(viewportHeight) && viewportHeight > 0) this._viewportHeight = viewportHeight;
  }

  spawn({ entityId, occupantGeneration = 0, worldEpoch = 0, x, y, z, width, colorHead, colorTail, linger, profile }) {
    let slot = -1;
    if (entityId != null && this.byEntity.has(entityId)) {
      const bound = this.byEntity.get(entityId);
      if (this.occupantGenerations[bound] === occupantGeneration && this.worldEpochs[bound] === worldEpoch) {
        slot = bound;
      } else {
        this.detachReleased(entityId, occupantGeneration, worldEpoch);
      }
    }
    if (slot < 0) {
      for (let n = 0; n < this.capacity; n++) {
        const i = this._cursor;
        this._cursor = (this._cursor + 1) % this.capacity;
        if (!this.alive[i]) { slot = i; break; }
      }
    }
    if (slot < 0) {
      slot = this._cursor;
      this._cursor = (this._cursor + 1) % this.capacity;
    }
    const prev = this.entityIds[slot];
    if (prev >= 0 && prev !== entityId) this.byEntity.delete(prev);
    // Quiet settled flight: update's early-out trusts live; waking a dead slot must
    // raise it here because _writeVertices only recounts on frames that run.
    const wasAlive = !!this.alive[slot];
    this.alive[slot] = 1;
    if (!wasAlive) this.live += 1;
    this.entityIds[slot] = entityId == null ? -1 : entityId;
    this.occupantGenerations[slot] = occupantGeneration;
    this.worldEpochs[slot] = worldEpoch;
    if (entityId != null) this.byEntity.set(entityId, slot);
    this.width[slot] = width || 0.5;
    this.linger[slot] = linger || 0.1;
    this.lingerAge[slot] = 0;
    this.phase[slot] = weaponEffectSeed(entityId == null ? ++this._spawnSerial : entityId) * Math.PI * 2;
    this.age[slot] = 0;
    this.profile[slot] = Number.isFinite(profile) ? profile : ribbonProfileForWidth(this.width[slot]);
    const ch = this._cHead.set(colorHead || '#34cfff');
    const ct = this._cTail.set(colorTail || '#5f80ff');
    const i3 = slot * 3;
    this.colHead[i3] = ch.r; this.colHead[i3 + 1] = ch.g; this.colHead[i3 + 2] = ch.b;
    this.colTail[i3] = ct.r; this.colTail[i3 + 1] = ct.g; this.colTail[i3 + 2] = ct.b;
    const hb = slot * this.segments * 3;
    for (let s = 0; s < this.segments; s++) {
      this.hist[hb + s * 3] = x;
      this.hist[hb + s * 3 + 1] = y;
      this.hist[hb + s * 3 + 2] = z;
    }
    this.histLen[slot] = 1;
    this.residual[slot] = 0;
    this.dirty[slot] = 1;
    this.sampleAge.fill(0, slot * this.segments, (slot + 1) * this.segments);
    return slot;
  }

  pushHead(entityId, x, y, z) {
    const slot = this.byEntity.get(entityId);
    if (slot == null || !this.alive[slot]) return;
    if (this.lingerAge[slot] > 0) return;
    const seg = this.segments, base = slot * seg, hb = base * 3;
    const h = this.hist, ages = this.sampleAge;
    const dx = x - h[hb], dy = y - h[hb+1], dz = z - h[hb+2];
    const distance = Math.hypot(dx, dy, dz);
    if (distance < 1e-4) return;
    if (this.histLen[slot] === 1) {
      h[hb+3] = h[hb]; h[hb+4] = h[hb+1]; h[hb+5] = h[hb+2];
      ages[base+1] = this.age[slot];
    }
    // Index zero follows the displayed head. The remaining knots stay on a
    // distance grid, including the launch point until it leaves the tail.
    const step = WAKE_VISIBLE_ARC_WU / (seg - 1);
    const span = this.residual[slot] + distance;
    const count = Math.min(seg - 1, Math.floor(span / step));
    const rest = span % step;
    const len = Math.min(seg, Math.max(2, this.histLen[slot]) + count);
    if (count) {
      h.copyWithin(hb + 3 * (count + 1), hb + 3, hb + 3 * (len - count));
      ages.copyWithin(base + count + 1, base + 1, base + len - count);
      for (let j = 1; j <= count; j++) {
        const back = (rest + (j - 1) * step) / distance;
        const p = hb + j * 3;
        h[p] = x - dx * back; h[p+1] = y - dy * back; h[p+2] = z - dz * back;
        ages[base+j] = this.age[slot] + (ages[base] - this.age[slot]) * back;
      }
    }
    h[hb] = x; h[hb+1] = y; h[hb+2] = z;
    ages[base] = this.age[slot];
    this.histLen[slot] = len;
    this.residual[slot] = rest;
    this.dirty[slot] = 1;
  }

  release(entityId) {
    const slot = this.byEntity.get(entityId);
    if (slot == null) return;
    this.lingerAge[slot] = Math.max(this.lingerAge[slot], 0.0001);
  }

  detachReleased(entityId, occupantGeneration = 0, worldEpoch = 0) {
    const slot = this.byEntity.get(entityId);
    if (slot == null) return;
    const sameLife = this.occupantGenerations[slot] === occupantGeneration && this.worldEpochs[slot] === worldEpoch;
    if (sameLife && !(this.lingerAge[slot] > 0)) return;
    this.lingerAge[slot] = Math.max(this.lingerAge[slot], 0.0001);
    this.byEntity.delete(entityId);
    this.entityIds[slot] = -1;
  }

  update(dt, cameraPos, accessibilityProfile = null) {
    const id = accessibilityProfile && accessibilityProfile.id;
    const reducedMotion = id === 'reduced-motion' || id === 'reduced-motion-and-flash';
    const reducedFlash = id === 'reduced-flash' || id === 'reduced-motion-and-flash';
    const elapsed = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    this.material.uniforms.uModulation.value = reducedFlash ? 0 : 1;
    // Quiet path: capacity linger walk + _writeVertices when live===0 was pure CPU;
    // mesh already visible=false and slots cleared after the frame that retired the last wake.
    if (!(this.live > 0)) {
      // Nothing is published on a quiet frame; say so, or the diagnostic keeps the last live frame's bytes.
      this.uploadedBytesLastFrame = 0;
      return;
    }
    for (let i = 0; i < this.capacity; i++) {
      if (!this.alive[i]) continue;
      if (elapsed && !this.lingerAge[i] && this.histLen[i] > 1) {
        this.age[i] += elapsed;
        this.dirty[i] = 1;
        const base = i * this.segments;
        while (this.histLen[i] > 1 && this.age[i] - this.sampleAge[base + this.histLen[i] - 1] > Math.max(.12, this.linger[i])) {
          this.histLen[i]--;
        }
        if (this.histLen[i] === 1) this.residual[i] = 0;
      }
      if (this.lingerAge[i] > 0) {
        this.lingerAge[i] += dt;
        if (this.lingerAge[i] >= this.linger[i]) {
          const id = this.entityIds[i];
          if (id >= 0) this.byEntity.delete(id);
          this.alive[i] = 0;
          this.entityIds[i] = -1;
        }
      }
    }
    this._writeVertices(cameraPos, reducedMotion);
  }

  _markSlot(slot) {
    if (slot < this._spanMin) this._spanMin = slot;
    if (slot > this._spanMax) this._spanMax = slot;
  }

  _writeVertices(cameraPos, reducedMotion) {
    const seg = this.segments;
    const pos = this.position;
    const col = this.color;
    const al = this.alpha;
    const nrm = this.normal;
    const shp = this.shape;
    const camX = cameraPos ? cameraPos.x : 0;
    const camY = cameraPos ? cameraPos.y : 12;
    const camZ = cameraPos ? cameraPos.z : 0;
    // The renderer clears updateRanges when it uploads. An untouched range list means the last
    // publication was consumed, so a fresh span starts; otherwise the span keeps accumulating
    // and a frame that was written but never drawn cannot strand a ghost wake on the GPU.
    if (this._dynamicAttributes[0].updateRanges.length === 0) {
      this._spanMin = Infinity;
      this._spanMax = -Infinity;
    }
    const previousLive = this.live;
    const budgetActive = this._budgetActive === true;
    const maxDrawn = budgetActive ? VFX_BUDGET.ribbonMaxDrawn : this.capacity;
    const visibleArcLimit = budgetActive ? VFX_BUDGET.ribbonVisibleArcWu : WAKE_VISIBLE_ARC_WU;
    const changed = camX !== this._cx || camY !== this._cy || camZ !== this._cz
      || this._lastHeight !== this._viewportHeight || this._lastFov !== this._fovDeg
      || this._lastBudget !== budgetActive || this._lastReduced !== reducedMotion;
    this._cx = camX; this._cy = camY; this._cz = camZ;
    this._lastHeight = this._viewportHeight; this._lastFov = this._fovDeg;
    this._lastBudget = budgetActive; this._lastReduced = reducedMotion;
    let live = 0;
    for (let i = 0; i < this.capacity; i++) {
      if (!this.alive[i]) { this.drawSlots[i] = -1; continue; }
      if (live >= maxDrawn) { this.drawSlots[i] = -1; continue; }
      // History slots stay stable for entity lookup; only GPU vertices pack into a live prefix.
      // A lone late-ring wake must not submit the geometry of 255 empty neighbours.
      const drawSlot = live++;
      if (!changed && !this.dirty[i] && !this.lingerAge[i] && this.drawSlots[i] === drawSlot) continue;
      this.dirty[i] = 0;
      this.drawSlots[i] = drawSlot;
      const vb = drawSlot * seg * SECTION;
      this._markSlot(drawSlot);
      // Termination: a released wake unravels from the head backwards, because the round that
      // was feeding it is gone. It never fades as one uniform sheet.
      const releaseT = this.lingerAge[i] > 0
        ? Math.min(1, this.lingerAge[i] / Math.max(0.001, this.linger[i]))
        : 0;
      const unravelEdge = releaseT * 1.25 - 0.25;
      const width = this.width[i];
      const profileId = this.profile[i];
      const movingSection = profileId === RIBBON_PROFILE.BRAID || profileId === RIBBON_PROFILE.FORK;
      // These inputs are constant across this wake's history. Keep the original
      // floor expression's product order below; reassociation can change Float32 output.
      const floorHeight = Math.max(1, Number(this._viewportHeight) || CHASE_CAMERA_VIEWPORT_HEIGHT);
      const floorPixels = RIBBON_MIN_PIXELS / floorHeight;
      const floorTan = tanHalfFov(this._fovDeg);
      const volumeGain = profileId === RIBBON_PROFILE.BRAID ? 4.0
        : profileId === RIBBON_PROFILE.FORK ? 3.2 : profileId === RIBBON_PROFILE.SHEET ? 2.4 : 1;
      const volumeWidth = width * volumeGain;
      const depthRatio = profileId === RIBBON_PROFILE.SHEET ? 0.32 : 0.7;
      const age = reducedMotion ? 0 : this.age[i];
      const phase = this.phase[i];
      const transportAge = age * 5.0;
      const hb = i * seg * 3;
      const i3 = i * 3;
      const hr = this.colHead[i3]; const hg = this.colHead[i3 + 1]; const hbCol = this.colHead[i3 + 2];
      const tr = this.colTail[i3]; const tg = this.colTail[i3 + 1]; const tb = this.colTail[i3 + 2];
      const usable = this.histLen[i];
      let arc = 0;
      let lastX = this.hist[hb];
      let lastY = this.hist[hb + 1];
      let lastZ = this.hist[hb + 2];
      for (let s = 0; s < seg; s++) {
        if (s >= usable || arc > visibleArcLimit) {
          // Collapse the remaining unused/beyond-arc tail in place without per-segment trig/hypot.
          const tailStart = vb + s * SECTION;
          const tailEnd = vb + seg * SECTION;
          al.fill(0, tailStart, tailEnd);
          for (let v = tailStart; v < tailEnd; v++) {
            const vp = v * 3;
            pos[vp] = lastX; pos[vp + 1] = lastY; pos[vp + 2] = lastZ;
          }
          break;
        }
        const p = hb + s * 3;
        const px = this.hist[p]; const py = this.hist[p + 1]; const pz = this.hist[p + 2];
        arc += Math.hypot(px - lastX, py - lastY, pz - lastZ);
        lastX = px; lastY = py; lastZ = pz;
        // Bisect adjacent segments without a miter extension at sharp turns.
        const q = hb + Math.min(usable - 1, s + 1) * 3;
        const prior = hb + Math.max(0, s - 1) * 3;
        let tx = this.hist[q] - this.hist[prior], ty = this.hist[q+1] - this.hist[prior+1], tz = this.hist[q+2] - this.hist[prior+2];
        const tm = Math.hypot(tx, ty, tz) || 1;
        tx /= tm; ty /= tm; tz /= tm;
        const ex = camX - px; const ey = camY - py; const ez = camZ - pz;
        const dist = Math.hypot(ex, ey, ez) || 1;

        // World-anchored frame; a closed section needs no camera-facing roll guard.
        let sx = -tz, sy = 0, sz = tx;
        const sm = Math.hypot(sx, sz);
        if (sm < 1e-4) { sx = 1; sz = 0; }
        else { sx /= sm; sz /= sm; }
        let nx = sy * tz - sz * ty;
        let ny = sz * tx - sx * tz;
        let nz = sx * ty - sy * tx;
        const nm = Math.hypot(nx, ny, nz) || 1;
        nx /= nm; ny /= nm; nz /= nm;

        const u = usable === 1 ? 1 : Math.min(1, arc / visibleArcLimit);
        const hidden = s >= usable || arc > visibleArcLimit;
        const lifetime = Math.max(.12, this.linger[i]);
        const remaining = 1 - (this.age[i] - this.sampleAge[i * seg + s]) / lifetime;
        const taper = hidden ? 0 : (1 - u) * (1 - u * 0.35) * Math.min(1, Math.max(0, remaining * 4));
        const floorW = floorPixels * (2 * Math.max(0.01, dist) * floorTan);
        // Special energy has a body; ballistic and starter wakes keep their terse silhouettes.
        const hw = 0.5 * Math.max(volumeWidth, floorW / depthRatio) * taper;
        const unravel = releaseT > 0
          ? Math.max(0, Math.min(1, (u - unravelEdge) / 0.35))
          : 1;
        const a = unravel * taper;
        const cr = hr + (tr - hr) * u;
        const cg = hg + (tg - hg) * u;
        const cb = hbCol + (tb - hbCol) * u;
        const transport = arc * 0.24 - transportAge + phase;
        const twist = profileId === RIBBON_PROFILE.BRAID ? transport
          : profileId === RIBBON_PROFILE.FORK ? Math.sin(transport) * 0.34 : 0;
        for (let k = 0; k < SECTION; k++) {
          const angle = SECTION_ANGLES[k] + twist;
          const sn = movingSection ? Math.sin(angle) : SECTION_SIN[k];
          const cs = movingSection ? Math.cos(angle) : SECTION_COS[k];
          const lobe = profileId === RIBBON_PROFILE.BRAID ? 1 + 0.18 * Math.cos(angle * 3 + transport)
            : profileId === RIBBON_PROFILE.FORK ? 0.7 + 0.3 * Math.abs(sn) : 1;
          const lateral = sn * hw * lobe;
          const vertical = cs * hw * depthRatio * lobe;
          const v = vb + s * SECTION + k;
          const vp = v * 3;
          pos[vp] = px + sx * lateral + nx * vertical;
          pos[vp + 1] = py + sy * lateral + ny * vertical;
          pos[vp + 2] = pz + sz * lateral + nz * vertical;
          col[vp] = cr; col[vp + 1] = cg; col[vp + 2] = cb;
          nrm[vp] = sx * sn + nx * cs / depthRatio;
          nrm[vp + 1] = sy * sn + ny * cs / depthRatio;
          nrm[vp + 2] = sz * sn + nz * cs / depthRatio;
          const sh = v * 4;
          shp[sh] = profileId; shp[sh + 1] = arc;
          shp[sh + 2] = phase; shp[sh + 3] = age;
          al[v] = a;
        }
      }
    }
    if (live < previousLive) {
      al.fill(0, live * seg * SECTION, previousLive * seg * SECTION);
      this._markSlot(live);
      this._markSlot(previousLive - 1);
    }
    this.live = live;
    this.geometry.setDrawRange(0, live * (seg - 1) * (SECTION - 1) * 6);
    this._publish();
    this.mesh.visible = live > 0;
  }

  /** Publish only the slot span that actually changed; idle slots never reach the bus. */
  _publish() {
    if (this._spanMax < this._spanMin) {
      this.uploadedBytesLastFrame = 0;
      return;
    }
    const seg = this.segments;
    const firstVertex = this._spanMin * seg * SECTION;
    const vertexCount = (this._spanMax - this._spanMin + 1) * seg * SECTION;
    let bytes = 0;
    for (let i = 0; i < this._dynamicAttributes.length; i++) {
      bytes += this._publishers[i](firstVertex, vertexCount);
    }
    this.uploadedBytesLastFrame = bytes;
  }

  /** Bytes a full unranged publication of every dynamic attribute would have cost. */
  get fullUploadBytes() {
    let bytes = 0;
    for (let i = 0; i < this._dynamicAttributes.length; i++) {
      bytes += this._dynamicAttributes[i].array.byteLength;
    }
    return bytes;
  }

  clear() {
    this.alive.fill(0);
    this.histLen.fill(0);
    this.entityIds.fill(-1);
    this.drawSlots.fill(-1);
    this.byEntity.clear();
    this.live = 0;
    this._cursor = 0;
    this._spanMin = Infinity;
    this._spanMax = -Infinity;
    this.uploadedBytesLastFrame = 0;
    this.geometry.setDrawRange(0, 0);
    this.mesh.visible = false;
  }

  dispose() {
    if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
    this.geometry.dispose();
    this.material.dispose();
    this.live = 0;
    this.alive.fill(0);
    this.byEntity.clear();
  }
}
