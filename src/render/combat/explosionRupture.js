import * as THREE from 'three';
import { createVfxEventGeometry } from '../vfx/runtime/eventGeometry.js';
import { explosionPattern01 } from './phasedExplosions.js';
import { resolveVfxAccessibilityProfile } from '../vfxAccessibility.js';
import { volatileClassOf } from '../../data/commodityVolatileClasses.js';
import {
  assertDynamicBufferOwnerWritable, commitDynamicBufferOwner, markDynamicBufferItems,
  registerDynamicBufferOwner, unregisterDynamicBufferOwner,
} from '../dynamicBufferRanges.js';
import { finite } from '../../core/math.js';

// These are different material constructions, not palettes on the same radial blast.
export const RUPTURE_FAMILY = Object.freeze({ mineral: 0, armor: 1, reactor: 2, fuel: 3 });
const HANDLED_PHASES = new Set([
  'ignition', 'contact-compression', 'terrain-spall', 'collision-shear', 'kinetic-tear',
  'internal', 'internal-secondary', 'breakup', 'rupture', 'pressure', 'residue',
]);

export function explosionRuptureFamily(entry) {
  if (entry.materialId === 'fuel' || entry.cause === 'fuel') return 'fuel';
  if (entry.materialId === 'rock' || entry.materialId === 'ice') return 'mineral';
  if (entry.materialId === 'reactor' || entry.cause === 'reactor') return 'reactor';
  if (entry.materialId === 'industrial' || entry.materialId === 'metal' || entry.materialId === 'armor') return 'armor';
  const source = String(entry.sourceType || '').toLowerCase();
  if (source.includes('volatile') || source.includes('fuel')) return 'fuel';
  if (source.includes('asteroid') || source.includes('rock') || source.includes('mineral')) return 'mineral';
  if (entry.cause === 'kinetic' || entry.cause === 'terrain_collision' || entry.cause === 'ship_collision') return 'armor';
  if ((!source || source === 'unknown') && entry.cause === 'explosive') return 'fuel';
  return 'reactor';
}

/** Resolve the destroyed substance, never the material of the weapon that struck it. */
export function explosionSourceMaterial(receipt = {}, entity = null) {
  const source = receipt.entity || entity;
  const data = source?.data || receipt.data || {};
  const material = receipt.materialId || receipt.presentation?.materialId || data.materialId;
  const cue = receipt.presentation || {};
  const cause = cue.cause || receipt.cause;
  if (material === 'reactor' || cause === 'reactor' || receipt.reactorFailure === true) return 'reactor';
  if (material === 'fuel' || cause === 'fuel' || cause === 'ignition'
    || receipt.type === 'volatile' || receipt.volatileClass === 'explosive'
    || receipt.payload === 'explosive' || receipt.payload === 'fuel'
    || receipt.payload?.volatileClass === 'explosive' || receipt.payload?.materialId === 'fuel'
    || receipt.burningFuel === true || cue.burningFuel === true || data.burningFuel === true
    || receipt.ignition === true || cue.ignition === true || receipt.ignited === true
    || data.volatileClass === 'explosive'
    || volatileClassOf(data.commodityId || receipt.commodityId)?.id === 'explosive'
    || data.typeId === 'ast_gas_cloud') return 'fuel';
  if (material === 'stone') return 'rock';
  if (material === 'crystal' || data.material === 'crystal' || receipt.material === 'crystal') return 'ice';
  if (material === 'industrial' || material === 'metal' || material === 'reactor') return material;
  if (material === 'rock' || material === 'ice' || material === 'hull' || material === 'armor') return material;
  const type = receipt.type || receipt.victimClass || source?.type;
  if (type === 'asteroid') return data.typeId === 'ast_icy' ? 'ice' : 'rock';
  if (type === 'ship' || type === 'drone' || type === 'station' || type === 'wreck') return 'hull';
  return 'unknown';
}

function ruptureAxis(entry) {
  if (entry.hasNormal && (entry.cause === 'terrain_collision' || entry.cause === 'ship_collision')) {
    let x = finite(entry.normalX), z = finite(entry.normalZ);
    if (x < -1e-8 || (Math.abs(x) <= 1e-8 && z < 0)) { x = -x; z = -z; }
    if (entry.cause === 'terrain_collision') {
      let into = x * finite(entry.targetVelocityX) + z * finite(entry.targetVelocityZ);
      if (Math.abs(into) <= 1e-8 && entry.hasDirection !== false) into = x * finite(entry.dirX) + z * finite(entry.dirZ);
      if (into > 1e-8) { x = -x; z = -z; }
    }
    if (Math.hypot(x, z) > 1e-8) return Math.atan2(z || 0, x || 0);
  }
  return Math.atan2(finite(entry.dirZ), finite(entry.dirX, 1));
}

// A rupture is the short split in the surface, not another debris or smoke
// emitter. Each branch shares its trunk, then opens on its own fault line.
const VERTEX = /* glsl */`
  attribute vec3 aOrigin;
  attribute vec4 aShape;
  attribute vec4 aPhase;
  attribute vec4 aMotion;
  attribute vec2 aAppearance;
  attribute vec2 aEventSection;
  varying vec4 vBreak;
  varying vec4 vSurface;
  varying float vFold;
  void main() {
    float age = aPhase.x;
    float t = clamp(age / max(aPhase.y, 0.0001), 0.0, 1.0);
    float seed = aPhase.z;
    float branch = aEventSection.x - 1.0;
    float u = uv.x;
    float fork = max(0.0, u - (0.27 + branch * 0.11));
    bool mineral = aShape.x < 0.5;
    float span = aShape.y * (mineral ? 1.6 : 1.24);
    float cleave = sin(11.0*u+seed*53.0)*0.28 + sin(29.0*u+seed*27.0)*0.14;
    float flare = sin(6.0*u+seed*17.0+t*2.5*aPhase.w)*0.26;
    float bend = (mineral ? cleave : flare) + fork*branch*(1.45+seed);
    float width = (mineral ? 0.12 : 0.33) * (1.0-0.48*abs(branch));
    float profile = (1.0-u*u) * (0.6+0.4*sin(3.14159*u));
    float theta = uv.y * 6.2831853;
    float drift = (1.0-exp(-age*2.6))*aPhase.w/2.6;
    float x = u * span * (1.0-0.31*abs(branch)) + aMotion.y * drift * 0.42;
    float z = aShape.z * bend + cos(theta)*profile*width*max(2.8,aShape.z);
    float y = sin(theta)*profile*width*aShape.w;
    vec2 axis = vec2(cos(aMotion.x),sin(aMotion.x));
    vec2 plane = x*axis + z*vec2(-axis.y,axis.x) + aMotion.zw * age;
    vec3 world = aOrigin + vec3(plane.x,y,plane.y);
    // Shade the actual folded tube. Use its existing cross-section so
    // the light break follows a torn edge when the camera banks.
    vFold = sin(theta)*0.8 + cos(theta)*0.6;
    vBreak = vec4(u, abs(branch), t, fork);
    vSurface = vec4(aShape.x,aAppearance,seed);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(world,1.0);
  }
`;

const FRAGMENT = /* glsl */`
  varying vec4 vBreak;
  varying vec4 vSurface;
  varying float vFold;
  void main() {
    float u = vBreak.x, t = vBreak.z, kind = vSurface.x;
    float head = 1.0 - (1.0-t)*(1.0-t)*(1.0-t);
    float exposure = 1.0-smoothstep(head,head+0.12,u);
    float split = mix(1.0,smoothstep(0.0,0.12,vBreak.w),vBreak.y);
    float peak = (1.0-smoothstep(0.0,0.17,abs(u-head))) * (1.0-t);
    float end = 1.0-smoothstep(0.12,kind < 0.5 ? 0.57 : 0.95,t);
    float opacity = min(0.56,vSurface.y*split*exposure*end*(0.9+peak));
    if (opacity < 0.003) discard;
    vec3 cold = kind < -0.5 ? vec3(0.50,0.90,1.25) : vec3(0.85,0.67,0.46);
    vec3 jet = kind > 1.5 && kind < 2.5 ? vec3(0.38,0.72,1.45) : vec3(1.42,0.42,0.08);
    vec3 colour = kind < 0.5 ? cold : (kind < 1.5 || vSurface.z <= 0.0) ? vec3(0.48,0.49,0.51) : mix(jet,vec3(1.55,0.92,0.42),vSurface.z*(1.0-t));
    // Graphite underside on snapped armour and stone, a cold narrow
    // milled edge on top. A reactor jet lights itself from inside.
    float face = smoothstep(-0.24, 0.08, vFold);
    float edge = smoothstep(0.60, 0.89, vFold);
    vec3 facet = mix(vec3(.52,.57,.73),vec3(1.02,.98,.94),face);
    facet += vec3(.16,.19,.20)*edge;
    colour *= kind < 1.5 ? facet : mix(vec3(1.0),facet,.32);
    gl_FragColor = vec4(colour*(0.75+0.9*peak),opacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class ExplosionRupture {
  constructor(scene, { capacity = 96, localize = null } = {}) {
    this.capacity = Math.max(8, Math.floor(capacity));
    this.time = 0;
    this.localize = localize;
    this.scratch = { x: 0, z: 0 };
    this.activeCount = 0;
    this.dirty = false;
    this.disposed = false;
    this.records = Array.from({ length: this.capacity }, () => ({ alive: false }));
    const geometry = createVfxEventGeometry({ instanced: true, rows: 8, columns: 5 });
    this.attributes = [3, 4, 4, 4, 2].map(size =>
      new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * size), size).setUsage(THREE.DynamicDrawUsage));
    const names = ['aOrigin', 'aShape', 'aPhase', 'aMotion', 'aAppearance'];
    for (let i = 0; i < names.length; i++) geometry.setAttribute(names[i], this.attributes[i]);
    const material = new THREE.ShaderMaterial({
      name: 'SF_ExplosionRupture_closed-event-volumes', vertexShader: VERTEX, fragmentShader: FRAGMENT,
      transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
      forceSinglePass: true, blending: THREE.NormalBlending, toneMapped: false,
    });
    material.userData.spacefaceTransientTechnique = 'closed-folded-event-volumes';
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'SF_VFX_explosion_rupture';
    // The native explosion scheduler publishes immediately, so loading owns the first draw.
    this.mesh.userData.spacefaceOpeningImmediateFirstUse = true;
    this.mesh.userData.spacefaceOpeningPrimeEmpty = true;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 11;
    this.mesh.visible = false;
    this.roots = [this.mesh];
    scene.add(this.mesh);
    this.dynamicBufferOwner = registerDynamicBufferOwner(scene, {
      id: 'explosion-rupture-sheets', mesh: this.mesh,
      attributes: this.attributes.map((attribute, i) => ({ name: names[i], attribute })),
    });
  }

  /** Called by the existing phased explosion scheduler; does not invent simulation events. */
  emitPhase(phase, entry, settings) {
    if (this.disposed || !entry || !HANDLED_PHASES.has(phase)) return false;
    const family = explosionRuptureFamily(entry), kind = RUPTURE_FAMILY[family];
    // The thermal atlas and the dust pool own the cooling body. Only a
    // fracture, compressed surface or opened vent needs a tear.
    if (phase === 'residue' || phase === 'pressure' || family === 'fuel'
        || (family === 'mineral' && phase !== 'rupture')) return true;
    const ice = entry.materialId === 'ice';
    const sourceRadius = Math.max(2, finite(entry.radius, 8));
    // Scale tightly to what was hit and cap every family so a single rupture lobe never
    // turns into an arena-covering cream shell or towers above ship hulls.
    const maxFamilyR = kind === 1 ? 11 : 12;
    const r = Math.min(sourceRadius, 7 + Math.sqrt(sourceRadius) * 1.8, maxFamilyR);
    if (settings) this.settings = settings;
    const effSettings = settings || this.settings;
    const video = effSettings && effSettings.video;
    const lowBudget = !!video && (
      video.qualityPreset === 'low'
      || video.qualityPreset === 'integrated'
      || video.qualityPreset === 'igpu60'
      || video.particleQuality === 'low'
    );
    const rawCount = phase === 'rupture' ? (kind === 0 ? 4 : kind === 2 ? (entry.classId === 'capital' ? 7 : 4) : 3)
      : phase === 'terrain-spall' || phase === 'kinetic-tear' ? 3 : 2;
    const count = lowBudget && rawCount > 0 ? Math.max(1, Math.ceil(rawCount * 0.5)) : rawCount;
    const maxActive = lowBudget ? Math.min(this.capacity, 24) : this.capacity;
    const radiusScale = entry.classId === 'capital' ? 1.12 : 1;
    const axis = ruptureAxis(entry);
    const ax = Math.cos(axis), az = Math.sin(axis);
    const vx = finite(entry.targetVelocityX), vz = finite(entry.targetVelocityZ);
    const y = finite(entry.y), vy = finite(entry.targetVelocityY);
    const frameStart = finite(entry.frameStart);
    const elapsed = Math.max(frameStart, finite(entry.phaseAt));
    const omega = finite(entry.angVel);
    const bx = finite(entry.x) - finite(entry.centerX, finite(entry.x));
    const bz = finite(entry.z) - finite(entry.centerZ, finite(entry.z));
    this.scratch.x = finite(entry.x); this.scratch.z = finite(entry.z);
    if (this.localize) this.localize(this.scratch.x, this.scratch.z, this.scratch);
    for (let i = 0; i < count; i++) {
      if (this.activeCount >= maxActive) break;
      const seed = explosionPattern01(entry.serial, phase, i, 44);
      const pick = explosionPattern01(entry.serial, phase, i, 45);
      const side = i % 2 ? 1 : -1;
      const primary = phase === 'rupture' || phase === 'kinetic-tear';
      const compact = kind === 0 || kind === 2;
      const phaseReach = phase === 'ignition' ? 0.40 : primary ? (compact ? 0.70 : 0.88) : 0.52;
      const spread = kind === 1 ? 0.44 : kind === 0 ? 4.75 : 5.8;
      let angle = axis + ((i + 0.5) / Math.max(1, count) - 0.5) * spread + (seed - 0.5) * (compact ? 0.82 : 0.34);
      if (ice) angle = axis + (i % 2 ? Math.PI : 0) + (Math.floor(i / 2) - 0.5) * 0.56 + (seed - 0.5) * 0.2;
      if (phase === 'internal-secondary') angle += 1.4;
      if (entry.cause === 'ship_collision' && kind === 1 && i % 2) angle += Math.PI;
      const seat = sourceRadius * (phase.includes('internal') ? 0.30 : compact ? 0.12 : 0.08);
      const seatSide = compact ? (pick - 0.5) * 2 : side;
      const seatAlong = compact ? (seed - 0.5) * seat * 0.70 : 0;
      let rec = this.records.find(row => !row.alive);
      if (!rec) break; // preserves admitted choreography rather than recycling live volumes
      const delay = i * (kind === 0 ? 0.014 : compact ? 0.036 + pick * 0.012 : 0.008);
      // The scheduler stores the original breach. Follow it to the moment
      // this seam opens, then release each jet with the local rim velocity.
      const at = elapsed + delay;
      const spin = omega * at, c = Math.cos(spin), s = Math.sin(spin);
      const ox = bx - az * seatSide * seat + ax * seatAlong;
      const oz = bz + ax * seatSide * seat + az * seatAlong;
      const rx = c * ox - s * oz, rz = s * ox + c * oz;
      Object.assign(rec, {
        alive: true, family, phase, serial: entry.serial,
        born: this.time + (elapsed - frameStart) + delay,
        life: (kind === 0 ? 0.34 : kind === 1 ? 0.31 : 0.39) * (0.85 + pick * 0.3),
        x: this.scratch.x - bx + vx * at + rx,
        y: y + vy * at - 0.90 - i * 0.04,
        z: this.scratch.z - bz + vz * at + rz,
        kind: ice ? -1 : kind, length: (ice ? 1.45 : 1) * r * phaseReach * radiusScale * (0.72 + seed * 0.48),
        width: r * (ice ? 0.135 : kind === 0 ? 0.25 : kind === 1 ? 0.22 : kind === 2 ? 0.27 : 0.30) * (0.85 + pick * 0.30),
        height: Math.min(2.0, r * (kind === 0 ? 0.12 : kind === 1 ? 0.15 : kind === 2 ? 0.18 : 0.16)),
        angle: angle + spin, speed: r * (primary ? (compact ? 2.2 : 1.7) : 0.45)
          * (compact ? 0.55 + pick * 1.05 : 0.7 + pick * 0.6),
        vx: vx - omega * rz, vy, vz: vz + omega * rx,
        seed, motion: 1,
        // Mineral cleavage carries as a coherent body; hot families keep their softer fronts.
        alpha: kind === 0 ? 0.56 : 0.40,
        heat: kind !== 2 || entry.combustible === false ? 0 : phase === 'ignition' ? 0.95 : 0.68,
      });
      this.activeCount++;
    }
    this.dirty = true;
    return true;
  }

  update(simTime, settings) {
    if (this.disposed) return;
    const next = finite(simTime, this.time);
    if (next < this.time - 1e-8) { this.clear(); this.time = next; return; }
    if (settings && settings !== this.settings) { this.settings = settings; this.dirty = true; }
    const profileId = resolveVfxAccessibilityProfile(this.settings).id;
    if (profileId !== this.profileId) { this.profileId = profileId; this.dirty = true; }
    if (next === this.time && !this.dirty) return;
    this.time = next;
    if (!this.activeCount && !this.dirty) return;
    this._publish(settings);
  }

  _publish(settings) {
    assertDynamicBufferOwnerWritable(this.dynamicBufferOwner);
    const profile = resolveVfxAccessibilityProfile(settings || this.settings);
    const motionScale = (settings || this.settings)?.video?.motionReduce ? 0.24 : 1;
    const [origin, shape, phase, motion, appearance] = this.attributes;
    let count = 0;
    for (const rec of this.records) {
      if (!rec.alive) continue;
      const age = this.time - rec.born;
      if (age >= rec.life) { rec.alive = false; this.activeCount--; continue; }
      if (age < 0) continue;
      // The shader advances XZ from aMotion.zw. Advance Y here on the same clock.
      origin.setXYZ(count, rec.x, rec.y + rec.vy * age, rec.z);
      shape.setXYZW(count, rec.kind, rec.length, rec.width, rec.height);
      phase.setXYZW(count, age, rec.life, rec.seed, rec.motion * motionScale);
      motion.setXYZW(count, rec.angle, rec.speed, rec.vx, rec.vz);
      appearance.setXY(count, rec.alpha * profile.flashOpacityScale, rec.heat);
      count++;
    }
    for (let i = 0; i < this.attributes.length; i++) markDynamicBufferItems(this.dynamicBufferOwner, i, 0, count);
    commitDynamicBufferOwner(this.dynamicBufferOwner, count);
    if (!this.dynamicBufferOwner) for (const attribute of this.attributes) attribute.needsUpdate = true;
    this.mesh.geometry.instanceCount = count;
    this.mesh.visible = count > 0;
    this.dirty = false;
  }

  reproject(dx, dz) {
    if (this.disposed || !this.activeCount) return;
    for (const rec of this.records) if (rec.alive) { rec.x += finite(dx); rec.z += finite(dz); }
    this.dirty = true;
    this._publish();
  }

  clear() {
    for (const rec of this.records) rec.alive = false;
    this.activeCount = 0;
    this.mesh.geometry.instanceCount = 0;
    this.mesh.visible = false;
    this.dirty = false;
    commitDynamicBufferOwner(this.dynamicBufferOwner, 0);
  }

  dispose() {
    if (this.disposed) return;
    this.clear();
    this.disposed = true;
    unregisterDynamicBufferOwner(this.dynamicBufferOwner);
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose(); this.mesh.material.dispose();
  }
}
