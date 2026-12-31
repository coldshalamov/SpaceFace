import {
  assertDynamicBufferOwnerWritable,
  commitDynamicBufferOwner,
  createRowPublisher,
  markDynamicBufferItems,
  registerDynamicBufferOwner,
  unregisterDynamicBufferOwner,
} from '../dynamicBufferRanges.js';
import { finiteOr } from '../../core/math.js';

const DEFAULT_MAX_BEAMS = 16;
const DEFAULT_TIMEOUT_S = 0.14;

/** Camera and source must be in the same render-local frame. Translation of the
 * world must never change the pixel footprint of an otherwise identical beam. */
export function beamViewDistance(camera, source, fallback = 144) {
  if (!camera?.position || !source || !Number.isFinite(source.x) || !Number.isFinite(source.z)) return fallback;
  const distance = Math.hypot(camera.position.x - source.x,
    camera.position.y - (Number.isFinite(source.y) ? source.y : 0), camera.position.z - source.z);
  return Number.isFinite(distance) && distance > 0 ? distance : fallback;
}
// Birth spool: a latched continuous beam grows out of the aperture instead of snapping to full
// width and brightness on the first presented frame (B10). The presentation keeps a short drain
// after the authoritative stop so the loaded conduit can cool at the work face instead of popping
// out of existence on the same render tick.
export const BEAM_BIRTH_S = 0.08;
export const BEAM_COOLING_S = 0.26;

/** Smooth 0..1 birth ramp; 1 once the beam has spooled. */
export function beamBirthGlow(ageS) {
  const t = Math.max(0, Math.min(1, (Number.isFinite(ageS) ? ageS : 0) / BEAM_BIRTH_S));
  return t * t * (3 - 2 * t);
}

function colorValue(value, fallback) {
  return value == null ? fallback : value;
}

function identityLocal(x, z, out) {
  out.x = x;
  out.z = z;
  return out;
}

function beamKey(payload) {
  if (!payload) return null;
  if (payload.beamKey != null && String(payload.beamKey).length > 0) return String(payload.beamKey);
  if (payload.ownerId == null) return null;
  return `${String(payload.ownerId)}:${payload.hardpointIdx || 0}`;
}

// Both layers follow the same slot and lifetime. Their moving vertices and
// world-distance coordinate travel together. Paint and lifecycle move on a
// separate stream so that a thermal contact never republishes the endpoints.
function createBeamLayers(THREE, capacity) {
  const uvs = new Float32Array(capacity * 4 * 2);
  const indices = new Uint16Array(capacity * 6);
  for (let slot = 0; slot < capacity; slot++) {
    const vertex = slot * 4;
    const index = slot * 6;
    indices[index] = vertex;
    indices[index + 1] = vertex + 1;
    indices[index + 2] = vertex + 2;
    indices[index + 3] = vertex;
    indices[index + 4] = vertex + 2;
    indices[index + 5] = vertex + 3;
    // Static per-quad axial/cross coordinates: u runs muzzle(0) -> contact(1), v runs across.
    const uv = slot * 8;
    uvs[uv] = 0; uvs[uv + 1] = 0;
    uvs[uv + 2] = 0; uvs[uv + 3] = 1;
    uvs[uv + 4] = 1; uvs[uv + 5] = 1;
    uvs[uv + 6] = 1; uvs[uv + 7] = 0;
  }
  const sharedUV = new THREE.BufferAttribute(uvs, 2);
  const sharedIndex = new THREE.BufferAttribute(indices, 1);
  const stream = stride => new THREE.InterleavedBuffer(
    new Float32Array(capacity * 4 * stride), stride,
  ).setUsage(THREE.DynamicDrawUsage);
  const poses = stream(7); // core.xyz, sheath.xyz, axial distance
  const styles = stream(9); // core.rgb, sheath.rgb, birth, stop, thermal class
  for (let i = 7; i < styles.array.length; i += styles.stride) styles.array[i] = -1;
  function layer(name, offset) {
    const g = new THREE.BufferGeometry();
    g.name = name;
    g.setIndex(sharedIndex);
    g.setAttribute('uv', sharedUV);
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(poses, 3, offset));
    g.setAttribute('color', new THREE.InterleavedBufferAttribute(styles, 3, offset));
    g.setAttribute('aSfAxial', new THREE.InterleavedBufferAttribute(poses, 1, 6));
    g.setAttribute('aSfBorn', new THREE.InterleavedBufferAttribute(styles, 1, 6));
    g.setAttribute('aSfStop', new THREE.InterleavedBufferAttribute(styles, 1, 7));
    g.setAttribute('aSfThermal', new THREE.InterleavedBufferAttribute(styles, 1, 8));
    return g;
  }
  return { poses, styles, core: layer('sf-combat-beam-core-batch', 0), halo: layer('sf-combat-beam-sheath-batch', 3) };
}

// A sustained beam is an energy conduit, not a colored rectangle. The injected structure gives
// the quad a loaded cross-section (bright internal strands running through a substantial body,
// M2), packets of energy travelling muzzle -> contact (E3), and a restrained work face where the
// authoritative ray meets matter. The endpoint is a broad folded contact response, not a second
// muzzle flash or a detached impact sprite.
// The donor stays MeshBasicMaterial so the dynamic-buffer owner contract and blend roles are
// untouched; uSfPulse lets the accessibility path quiet the travelling term without removing
// the filament.
function applyBeamShaderStructure(material, shared, role) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSfTime = shared.time;
    shader.uniforms.uSfPulse = shared.pulse;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSfBeam;\nvarying float vSfAxial;\nvarying float vSfBorn;\nvarying float vSfStop;\nvarying float vSfThermal;\nattribute float aSfAxial;\nattribute float aSfBorn;\nattribute float aSfStop;\nattribute float aSfThermal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSfBeam = uv;\nvSfAxial = aSfAxial;\nvSfBorn = aSfBorn;\nvSfStop = aSfStop;\nvSfThermal = aSfThermal;');
    if (role === 'core') {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vSfBeam;\nvarying float vSfAxial;\nvarying float vSfBorn;\nvarying float vSfStop;\nvarying float vSfThermal;\nuniform float uSfTime;\nuniform float uSfPulse;')
        .replace('#include <color_fragment>', `#include <color_fragment>
{
  float sfAcross = abs(vSfBeam.y * 2.0 - 1.0);
  // The conduit loads from the aperture toward the authoritative contact. A small ignition floor
  // keeps the first frame legible, while the moving front prevents a static white bar at spawn.
  float sfAge = max(0.0, uSfTime - vSfBorn);
  float sfArrival;
  float sfReleaseAge = vSfStop < -0.5 ? 0.0 : max(0.0, uSfTime - vSfStop);
  float sfCooling = vSfStop < -0.5 ? 1.0 : 1.0 - smoothstep(0.0, 0.26, sfReleaseAge);
  float sfDrainFront = vSfStop < -0.5 ? 1.1 : smoothstep(0.0, 1.0, sfReleaseAge / 0.26);
  float sfDrain = vSfStop < -0.5
    ? 1.0
    : smoothstep(sfDrainFront - 0.16, sfDrainFront + 0.16, vSfBeam.x);

  // A short leading edge and a longer wake travel in world units. The mesh ends at the cut.
  float sfPhase = fract(vSfAxial / 18.0 - uSfTime * 4.5 + vSfBeam.y * 0.045);
  float sfTravel = smoothstep(0.18, 0.83, sfPhase) * (1.0 - smoothstep(0.83, 1.0, sfPhase));
  float sfEnergy;
  if (vSfThermal <= 0.5) {
    sfArrival = 0.20 + 0.80 * smoothstep(0.0, 0.14, sfAge - vSfAxial * 0.0034);
    // A loaded volume has a hot spine, a softer wall, and dark moving separation between the
    // internal strands. These folds are phased on world distance, so a retarget cannot stretch the
    // material into a rubber band.
    float sfSpine = pow(max(0.0, 1.0 - sfAcross), 2.35);
    float sfWall = 1.0 - smoothstep(0.52, 0.92, sfAcross);
    float sfRiftA = 0.5 + 0.5 * sin(vSfAxial * 1.65 - uSfTime * 34.0 + vSfBeam.y * 5.0);
    float sfRiftB = 0.5 + 0.5 * sin(vSfAxial * 0.76 + uSfTime * 23.0 - vSfBeam.y * 3.0);
    float sfCrest = 0.5 + 0.5 * sin(vSfAxial * 2.35 - uSfTime * 64.0 + vSfBeam.y * 4.0);
    float sfInternal = 0.66 + 0.20 * sfRiftA + 0.14 * sfRiftB;
    float sfLoadedBody = (sfWall * 0.58 + sfSpine * (0.96 + 0.24 * sfCrest)) * sfInternal;

    // At the far end, the same volume opens into a folded work face. It is tied to uv.x==1 (the
    // receipt's contact point), broad enough to read at gameplay scale, and lower-radiance than the
    // spine so it reads as force doing work rather than a second primary flash.
    float sfContactBand = smoothstep(0.64, 0.96, vSfBeam.x);
    float sfFaceCenter = 0.50 + 0.18 * sin(uSfTime * 17.0 + vSfAxial * 0.42);
    float sfFaceRidge = 1.0 - smoothstep(0.08, 0.34, abs(vSfBeam.y - sfFaceCenter));
    float sfFaceFold = 0.5 + 0.5 * sin(vSfBeam.y * 13.0 - uSfTime * 41.0 + vSfAxial);
    float sfWorkFace = sfContactBand * (0.28 + 0.72 * sfFaceRidge) * (0.60 + 0.40 * sfFaceFold);

    // The aperture remains a small source lip; it no longer has to carry the whole beam's read.
    float sfMuzzle = 1.0 - smoothstep(0.0, 0.12, vSfBeam.x);
    sfEnergy = sfLoadedBody * (0.72 + 0.28 * sfTravel * uSfPulse)
      + sfWorkFace * 0.66 + sfMuzzle * 0.32;
    // The outer wall is transparent at the cut. An opaque zero-energy
    // edge on this normal-blended strip carved black rails into bright steel.
    diffuseColor.a *= 1.0 - smoothstep(0.64, 0.99, sfAcross);
  } else {
    // A lower-contrast crest travels inside the thermal filament.
    // Contact class is authoritative: 1 empty space, 2 shield, 3 material.
    float sfEdge = 1.0 - smoothstep(0.68, 1.0, sfAcross);
    float sfHotCore = exp(-10.0 * sfAcross * sfAcross);
    float sfEnd = (1.0 - vSfBeam.x) * vSfAxial / max(vSfBeam.x, 0.001);
    float sfSeat = exp(-sfEnd * sfEnd * 0.075) * step(2.5, vSfThermal) * smoothstep(0.001, 0.03, vSfBeam.x);
    float sfMicro = 0.96 + 0.04 * sin(vSfAxial * 0.58 - uSfTime * 5.0) * uSfPulse;
    diffuseColor.rgb = mix(diffuseColor.rgb * (0.62 + 0.7 * sfHotCore),
      vec3(3.0, 0.63, 0.24), sfHotCore * sfSeat * 0.82 * uSfPulse);
    sfEnergy = (0.74 + sfHotCore * 0.5 + sfSeat * 0.45 + sfTravel * sfHotCore * .18 * uSfPulse) * sfMicro;
    sfArrival = 0.65 + 0.35 * smoothstep(0.0, 0.065, sfAge);
    diffuseColor.a *= sfEdge;
  }
  // Straight alpha already gates the arriving front. Multiplying the core
  // by arrival twice painted a dark line over the deck during ignition.
  diffuseColor.rgb *= sfEnergy * sfCooling * (0.18 + 0.82 * sfDrain);
  diffuseColor.a *= clamp(sfArrival * sfCooling * (0.26 + 0.74 * sfDrain), 0.0, 1.0);
}`);
    } else {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vSfBeam;\nvarying float vSfAxial;\nvarying float vSfBorn;\nvarying float vSfStop;\nvarying float vSfThermal;\nuniform float uSfTime;\nuniform float uSfPulse;')
        .replace('#include <color_fragment>', `#include <color_fragment>
{
  float sfAcross = abs(vSfBeam.y * 2.0 - 1.0);
  float sfAge = max(0.0, uSfTime - vSfBorn);
  float sfArrival;
  float sfReleaseAge = vSfStop < -0.5 ? 0.0 : max(0.0, uSfTime - vSfStop);
  float sfCooling = vSfStop < -0.5 ? 1.0 : 1.0 - smoothstep(0.0, 0.26, sfReleaseAge);
  float sfDrainFront = vSfStop < -0.5 ? 1.1 : smoothstep(0.0, 1.0, sfReleaseAge / 0.26);
  float sfDrain = vSfStop < -0.5
    ? 1.0
    : smoothstep(sfDrainFront - 0.18, sfDrainFront + 0.18, vSfBeam.x);
  float sfEnergy;
  if (vSfThermal <= 0.5) {
    sfArrival = 0.16 + 0.84 * smoothstep(0.0, 0.18, sfAge - vSfAxial * 0.0030);
    float sfSheath = pow(max(0.0, 1.0 - sfAcross), 1.65) + (1.0 - smoothstep(0.58, 0.96, sfAcross)) * 0.28;
    float sfTravel = 0.5 + 0.5 * sin(vSfAxial * 1.12 - uSfTime * 78.0);
    float sfContactBand = smoothstep(0.62, 0.98, vSfBeam.x);
    float sfFaceFold = 0.5 + 0.5 * sin(vSfBeam.y * 10.0 - uSfTime * 29.0 + vSfAxial * 0.8);
    float sfWorkFace = sfContactBand * (0.20 + 0.80 * sfFaceFold);
    float sfMuzzle = 1.0 - smoothstep(0.0, 0.2, vSfBeam.x);
    sfEnergy = sfSheath * (0.24 + 0.65 * sfTravel * uSfPulse) + sfWorkFace * 0.42 * (1.0 - smoothstep(0.48, 1.0, sfAcross))
      + 0.25 * sfMuzzle * sfSheath;
  } else {
    float sfEnd = (1.0 - vSfBeam.x) * vSfAxial / max(vSfBeam.x, 0.001);
    float sfSeat = exp(-sfEnd * sfEnd * 0.04) * step(2.5, vSfThermal) * smoothstep(0.001, 0.03, vSfBeam.x);
    float sfAura = exp(-3.8 * sfAcross * sfAcross) * (1.0 - smoothstep(0.82, 1.0, sfAcross));
    sfEnergy = sfAura * (0.95 + 0.68 * sfSeat * uSfPulse);
    sfArrival = 0.65 + 0.35 * smoothstep(0.0, 0.065, sfAge);
  }
  diffuseColor.rgb *= sfEnergy * sfCooling * (0.16 + 0.84 * sfDrain);
  diffuseColor.a *= clamp(sfArrival * sfCooling * (0.20 + 0.80 * sfDrain), 0.0, 1.0);
}`);
    }
  };
  // The two roles inject different sources; make the program cache key reflect that.
  material.customProgramCacheKey = () => `sf-beam-structure-${role}`;
}

// One construction site for both beam-layer recipes — the pool and the precompile salvo specimen
// share it so the staged draw resolves the same program keys a live beam later hits.
function createBeamLayerMaterials(THREE, shared) {
  const coreMaterial = new THREE.MeshBasicMaterial({
    name: 'sf-combat-beam-core',
    color: 0xffffff,
    transparent: true,
    opacity: 1,
    depthTest: true,
    depthWrite: false,
    // A sustained connection needs a stable energy filament even against true black space.
    // Normal blending supplies that readable structural core; only the surrounding sheath is
    // additive, so beam identity no longer depends on bloom or exposure.
    blending: THREE.NormalBlending,
    toneMapped: false,
    vertexColors: true,
    side: THREE.DoubleSide,
    // Flat ribbons have no rear shell to sort. Draw either winding in one pass.
    forceSinglePass: true,
  });
  applyBeamShaderStructure(coreMaterial, shared, 'core');
  const haloMaterial = new THREE.MeshBasicMaterial({
    name: 'sf-combat-beam-sheath',
    color: 0xffffff,
    transparent: true,
    opacity: 0.34,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    vertexColors: true,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  applyBeamShaderStructure(haloMaterial, shared, 'sheath');
  return { coreMaterial, haloMaterial };
}

// Specimen pair for the startup precompile salvo: both beam-layer programs resolve inside the
// staged 1x1 draw instead of linking on the first sustained beam mid-combat. The live pool's
// quad batches carry aSfAxial/aSfBorn/aSfStop; the shader declares them as attributes, so a plain
// quad resolves the identical program key — absent attributes read constant zero.
export function createPersistentBeamPrecompileMeshes(THREE) {
  const shared = { time: { value: 0 }, pulse: { value: 1 } };
  const mats = createBeamLayerMaterials(THREE, shared);
  const geometry = new THREE.PlaneGeometry(2, 2);
  geometry.setAttribute('aSfThermal', new THREE.BufferAttribute(new Float32Array(4), 1));
  const core = new THREE.Mesh(geometry, mats.coreMaterial);
  const halo = new THREE.Mesh(geometry, mats.haloMaterial);
  core.name = 'SF_Precompile_CombatBeam_Core';
  halo.name = 'SF_Precompile_CombatBeam_Sheath';
  core.frustumCulled = false;
  halo.frustumCulled = false;
  const group = new THREE.Group();
  group.name = 'SF_Precompile_PersistentBeams';
  group.add(halo, core);
  return group;
}

/**
 * Two draw calls for every live continuous weapon beam: one opaque-hot core and one restrained
 * additive sheath. Simulation owns hit rays; this bounded pool only mirrors presentation receipts.
 */
export class PersistentCombatBeamPool {
  constructor(THREE, options = {}) {
    this.THREE = THREE;
    this.maxBeams = Math.max(1, options.maxBeams || DEFAULT_MAX_BEAMS);
    this.timeoutS = Math.max(0.05, options.timeoutS || DEFAULT_TIMEOUT_S);
    this.activeCount = 0;
    this.startCount = 0;
    this._combatEpoch = 0;
    this._combatSequence = 0;
    this._byKey = new Map();
    this._entries = Array.from({ length: this.maxBeams }, (_, slot) => ({
      slot,
      active: false,
      key: null,
      ownerId: null,
      ownerGeneration: null,
      beamBurst: null,
      packetSequence: 0,
      packetTick: -1,
      weaponId: null,
      sourceLife: null, sourceLocalForward: null, sourceLocalSide: null, sourceLocalY: null,
      blocked: false, contactId: null, contactLife: null, contactLocalX: null, contactLocalZ: null, contactLocalY: null,
      thermalClass: 0, radiance: 1, slotIdx: 0, bearing: 0, muzzleFraction: 1,
      thermalSeat: { x: 0, y: 0, z: 0, toX: 0, toY: 0, toZ: 0 },
      fromX: 0,
      fromZ: 0,
      toX: 0,
      toZ: 0,
      y: 0.35, toY: 0.35, spatial: false,
      widthMul: 1,
      quadValid: false,
      across: new THREE.Vector3(),
      quadAx: 0, quadAz: 0, quadBx: 0, quadBz: 0, quadY: 0, quadToY: 0, quadWidth: 0,
      quadStopping: false, quadThermal: false, quadReduced: false,
      bornAt: -Infinity,
      lastSeen: -Infinity,
      stopping: false,
      explicitStop: false,
      stopAt: -Infinity,
      coreR: 1,
      coreG: 1,
      coreB: 1,
      haloR: 0.4,
      haloG: 0.8,
      haloB: 1,
    }));

    this._localA = { x: 0, z: 0 };
    this._localB = { x: 0, z: 0 };
    this._eye = new THREE.Vector3();
    this._viewMix = 0;
    this._ray = new THREE.Vector3();
    this._towardEye = new THREE.Vector3();
    this._facing = new THREE.Vector3();
    this._color = new THREE.Color();
    // Shared uniform objects: one time base and one accessibility pulse scale for both layers.
    this._beamShaderShared = { time: { value: 0 }, pulse: { value: 1 } };

    // Each layer is one dynamic quad batch. This retains a bounded two-draw pool while avoiding the
    // zero-pixel failure mode seen with a live InstancedMesh whose instance transforms were valid
    // but did not survive the normal-route render path. Slots are rewritten in place; no objects or
    // typed arrays are allocated by update().
    const layers = createBeamLayers(THREE, this.maxBeams);
    this._poses = layers.poses;
    this._styles = layers.styles;
    this.geometry = layers.core;
    const beamMaterials = createBeamLayerMaterials(THREE, this._beamShaderShared);
    this.coreMaterial = beamMaterials.coreMaterial;
    this.haloMaterial = beamMaterials.haloMaterial;
    this.core = new THREE.Mesh(layers.core, this.coreMaterial);
    this.halo = new THREE.Mesh(layers.halo, this.haloMaterial);
    this.core.name = 'sf-combat-beam-core-pool';
    this.halo.name = 'sf-combat-beam-sheath-pool';
    this.core.frustumCulled = false;
    this.halo.frustumCulled = false;
    this.core.renderOrder = 23;
    this.halo.renderOrder = 22;

    this.group = new THREE.Group();
    this.group.name = 'sf-persistent-combat-beams';
    this.group.userData.spacefacePersistentCombatBeams = true;
    this.group.add(this.halo, this.core);
    this.group.visible = false;

    this._owner = registerDynamicBufferOwner(options.scene, {
      id: 'persistent-combat-beams',
      mesh: this.core,
      attributes: [
        { name: 'poses', attribute: this._poses },
        { name: 'styles', attribute: this._styles },
      ],
    });
    this._direct = this._owner ? null : [createRowPublisher(this._poses), createRowPublisher(this._styles)];
    this._dirty = false;
  }

  upsert(payload, timeS, profile = null, packetWrite = false) {
    const key = beamKey(payload);
    const from = payload && (payload.from || payload.origin);
    const to = payload && payload.to;
    if (!key || !from || !to) return false;
    let entry = this._byKey.get(key);
    if (entry && entry.ownerGeneration != null && payload.ownerGeneration != null
        && entry.ownerGeneration !== payload.ownerGeneration) {
      if (payload.ownerGeneration < entry.ownerGeneration) return false;
      this._release(entry);
      entry = null;
    }
    if (entry && entry.beamBurst != null && payload.beamBurst != null && entry.beamBurst !== payload.beamBurst) {
      if (payload.beamBurst < entry.beamBurst) return false;
      this._release(entry);
      entry = null;
    }
    if (entry?.packetSequence && !packetWrite && payload.tick <= entry.packetTick) return true;
    if (!entry) {
      entry = this._claimEntry(key);
      entry.bornAt = finiteOr(timeS, 0);
      this.startCount++;
    } else if (entry.stopping) {
      if (entry.explicitStop) {
        // An explicit stop is a real source transition. Retire the draining slot before claiming
        // it again so the new receipt gets a fresh birth clock and one new source ignition. Lost
        // update receipts use the non-explicit drain below and keep their original lifecycle.
        this._release(entry);
        entry = this._claimEntry(key);
        entry.bornAt = finiteOr(timeS, 0);
        this.startCount++;
      } else {
        // A receipt arriving during a timeout drain re-latches the same loaded volume. It does not
        // restart the source animation or allocate another slot.
        entry.stopping = false;
        entry.stopAt = -Infinity;
      }
    }
    entry.fromX = finiteOr(from.x, entry.fromX);
    entry.fromZ = finiteOr(from.z, entry.fromZ);
    entry.toX = finiteOr(to.x, entry.toX);
    entry.toZ = finiteOr(to.z, entry.toZ);
    // The receipt's own line. The drawn origin moves between receipts; its bearing does not.
    entry.bearing = Math.atan2(entry.toZ - entry.fromZ, entry.toX - entry.fromX);
    entry.slotIdx = payload.hardpointIdx ?? entry.slotIdx;
    entry.muzzleFraction = payload.muzzleFraction ?? 1;
    entry.y = finiteOr(from.y, finiteOr(payload.y, 0.35));
    entry.toY = finiteOr(to.y, entry.y);
    // A legacy muzzle may have its own lift. Only a measured end makes a spatial ray.
    entry.spatial = payload.spatial ?? Number.isFinite(to.y);
    entry.widthMul = Math.max(0.5, finiteOr(profile && profile.sizeMul, 1))
      * (Number.isFinite(payload.beamWidthMult) && payload.beamWidthMult > 0 ? payload.beamWidthMult : 1);
    entry.ownerId = payload.ownerId == null ? entry.ownerId : payload.ownerId;
    entry.ownerGeneration = payload.ownerGeneration ?? entry.ownerGeneration;
    entry.beamBurst = payload.beamBurst ?? entry.beamBurst;
    entry.weaponId = payload.weaponId == null ? entry.weaponId : payload.weaponId;
    entry.thermalClass = entry.weaponId === 'wpn_incinerator_m'
      ? (payload.thermalContact === 'material' ? 3 : payload.thermalContact === 'shield' ? 2 : 1) : 0;
    entry.sourceLife = payload.sourceLife ?? null;
    entry.sourceLocalForward = payload.sourceLocalForward ?? null;
    entry.sourceLocalSide = payload.sourceLocalSide ?? null;
    entry.sourceLocalY = payload.sourceLocalY ?? null;
    entry.blocked = payload.blocked === true;
    entry.contactId = payload.contactId ?? null;
    entry.contactLife = payload.contactLife ?? null;
    entry.contactLocalX = payload.contactLocalX ?? null;
    entry.contactLocalZ = payload.contactLocalZ ?? null;
    entry.contactLocalY = payload.contactLocalY ?? null;
    entry.lastSeen = finiteOr(timeS, 0);
    const birth = beamBirthGlow(entry.lastSeen - entry.bornAt);
    // Shader arrival supplies the directional load, but the source lip needs enough authored
    // material on frame zero to avoid the black first-frame failure in a normal-speed capture.
    const birthIntensity = (0.24 + 0.76 * birth)
      * (entry.thermalClass && entry.quadValid && entry.quadReduced ? 0.42 : 1);
    this._color.set(colorValue(profile && profile.coreColor, 0xffffff));
    const radiance = Math.max(1, finiteOr(profile && profile.beamRadiance, 1));
    entry.radiance = radiance;
    entry.coreR = this._color.r * radiance;
    entry.coreG = this._color.g * radiance;
    entry.coreB = this._color.b * radiance;
    this._color.set(colorValue(profile && profile.accentColor, 0x66ccff));
    entry.haloR = this._color.r * radiance;
    entry.haloG = this._color.g * radiance;
    entry.haloB = this._color.b * radiance;
    this._writeStyle(entry, birthIntensity);
    this._commit();
    this.group.visible = true;
    return true;
  }

  applyCombatFrame(view, timeS, profileFor) {
    const epoch = view?.active ? view.epoch : 0;
    const sequence = view?.active ? view.sequence : 0;
    if (epoch === this._combatEpoch && sequence === this._combatSequence) return;
    if (epoch !== this._combatEpoch) {
      for (const entry of this._entries) if (entry.active && entry.packetSequence) this._release(entry);
    }
    this._combatEpoch = epoch;
    this._combatSequence = sequence;
    if (sequence === 0) return;
    for (const beam of view.beams) {
      if (!this.upsert(beam, timeS, profileFor(beam), true)) continue;
      const entry = this._byKey.get(beam.beamKey);
      entry.packetSequence = sequence;
      entry.packetTick = view.tick;
    }
    for (const entry of this._entries) {
      if (entry.active && entry.packetSequence && entry.packetSequence !== sequence) {
        this._beginRelease(entry, timeS, true);
      }
    }
  }

  containsCommittedBeam(beam) {
    const entry = this._byKey.get(beam.beamKey);
    return !!entry && !entry.stopping && entry.packetSequence === beam.sequence
      && entry.ownerId === beam.ownerId && entry.ownerGeneration === beam.ownerGeneration
      && entry.beamBurst === beam.beamBurst && entry.weaponId === beam.weaponId;
  }

  retarget(payload, timeS) {
    if (!payload || !payload.pos) return 0;
    const ownerId = payload.attackerId == null ? payload.ownerId : payload.attackerId;
    let updated = 0;
    for (const entry of this._entries) {
      if (!entry.active || entry.packetSequence || entry.ownerId !== ownerId) continue;
      if (payload.weaponId != null && entry.weaponId !== payload.weaponId) continue;
      if (payload.beamKey != null && entry.key !== String(payload.beamKey)) continue;
      // Incinerator fire receipts already carry independently resolved endpoints.
      if (entry.weaponId === 'wpn_incinerator_m' && payload.beamKey == null) continue;
      entry.toX = finiteOr(payload.pos.x, entry.toX);
      entry.toZ = finiteOr(payload.pos.z, entry.toZ);
      entry.toY = finiteOr(payload.pos.y, entry.toY);
      entry.lastSeen = finiteOr(timeS, entry.lastSeen);
      updated++;
    }
    return updated;
  }

  stop(payload, timeS = null) {
    const key = beamKey(payload);
    const entry = key ? this._byKey.get(key) : null;
    if (!entry) return false;
    if (entry.ownerGeneration != null && payload.ownerGeneration != null
        && entry.ownerGeneration !== payload.ownerGeneration) return false;
    if (entry.beamBurst != null && payload.beamBurst != null && entry.beamBurst !== payload.beamBurst) return false;
    if (entry.packetSequence && payload.tick < entry.packetTick) return false;
    this._beginRelease(entry, finiteOr(timeS, entry.lastSeen), true);
    return true;
  }

  /**
   * @param {function|null} resolveOrigin Optional live socket lookup, `(entry) => pose|null` in the
   *   same global frame the receipts arrive in. Sim receipts refresh the aperture once per tick;
   *   this lets a sustained beam stay welded to the firing socket at display rate while the ship
   *   turns, instead of stepping. It only moves the drawn origin - the contact end stays exactly
   *   where the simulation put it, so nothing here can invent a hit.
   */
  update(timeS, toLocal, accessibility = null, cameraFloor = 0, resolveOrigin = null, eye = null, viewMix = 1) {
    // Quiet open flight: capacity walk (prod 16) + shader uniform refresh while
    // activeCount===0 was pure CPU; group.visible already false after last release.
    if (!(this.activeCount > 0)) {
      this.group.visible = false;
      return 0;
    }
    const localize = typeof toLocal === 'function' ? toLocal : identityLocal;
    const socketOf = typeof resolveOrigin === 'function' ? resolveOrigin : null;
    const mix = viewMix > 0 && Number.isFinite(eye?.x) && Number.isFinite(eye.y) && Number.isFinite(eye.z)
      ? Math.min(1, viewMix) : 0;
    const viewChanged = mix !== this._viewMix || (mix > 0 && !this._eye.equals(eye));
    if (mix > 0 && viewChanged) this._eye.copy(eye);
    this._viewMix = mix;
    const now = finiteOr(timeS, 0);
    const reducedFlash = !!(accessibility && (
      accessibility.reducedFlash || accessibility.flashOpacityScale < 1
    ));
    this._beamShaderShared.time.value = now;
    this._beamShaderShared.pulse.value = reducedFlash ? 0.3 : 1;
    for (let entryIndex = 0; entryIndex < this._entries.length; entryIndex++) {
      const entry = this._entries[entryIndex];
      if (!entry.active) continue;
      if (!entry.stopping && now - entry.lastSeen > this.timeoutS) {
        // A lost receipt is still a release, not an instantaneous delete. This keeps the pool
        // honest under packet loss while preserving a visible source-to-contact drain.
        this._beginRelease(entry, entry.lastSeen, false);
      }
      if (entry.stopping && now - entry.stopAt >= BEAM_COOLING_S) {
        this._release(entry);
        continue;
      }
      // Thermal sockets carry per-ray local seats; the live resolver must never fall back
      // to a generic single aperture for a twin. Keep last measured geometry on loss.
      let ay = entry.y, by = entry.toY;
      if (entry.stopping && entry.spatial && entry.quadValid) {
        ay = entry.quadY;
      } else if (socketOf && entry.ownerId != null && !entry.thermalClass) {
        const socket = socketOf(entry);
        if (socket && Number.isFinite(socket.x) && Number.isFinite(socket.z)) {
          // A planar receipt keeps its authored lift even on a raised gun.
          if (entry.spatial) ay = finiteOr(socket.y, ay);
          entry.fromX = socket.x;
          entry.fromZ = socket.z;
        }
      }
      // Thermal source/target transforms are returned as presentation-only overrides.
      // Keep the authoritative receipt intact for repeated updates and rebases.
      let thermalPose = null;
      if (entry.thermalClass) {
        // Drain the last displayed ray in world space, even across a rebase.
        // The resolver reuses one scratch pose for both guns, so copy each pair.
        thermalPose = entry.thermalSeat;
        if (!entry.stopping || !entry.quadValid || !entry.quadThermal) {
          const seat = !entry.stopping && socketOf && Number.isFinite(entry.sourceLocalForward)
            ? socketOf(entry) : null;
          thermalPose.x = finiteOr(seat?.x, entry.fromX);
          thermalPose.y = finiteOr(seat?.y, entry.y);
          thermalPose.z = finiteOr(seat?.z, entry.fromZ);
          thermalPose.toX = finiteOr(seat?.toX, entry.toX);
          thermalPose.toY = finiteOr(seat?.toY, entry.toY);
          thermalPose.toZ = finiteOr(seat?.toZ, entry.toZ);
        }
        ay = thermalPose.y;
        by = thermalPose.toY;
      }
      localize(thermalPose?.x ?? entry.fromX, thermalPose?.z ?? entry.fromZ, this._localA);
      const ax = this._localA.x;
      const az = this._localA.z;
      localize(thermalPose?.toX ?? entry.toX, thermalPose?.toZ ?? entry.toZ, this._localB);
      const bx = this._localB.x;
      const bz = this._localB.z;
      // Preserve a stable core through the normal route's video downscale as well as fixed stills.
      // The beam remains a restrained two-layer line, but the prior 0.48 width visually vanished
      // in consecutive 720p evidence frames despite the pool staying live.
      // Birth spool scales the drawn width, not the simulated connection: the beam exists at full
      // length immediately and opens from a filament to its full cross-section.
      const birth = beamBirthGlow(now - entry.bornAt);
      const birthWidth = 0.22 + 0.78 * (birth * birth * (3 - 2 * birth));
      const coolWidth = entry.stopping
        ? 0.84 + 0.16 * (1 - Math.min(1, Math.max(0, (now - entry.stopAt) / BEAM_COOLING_S)))
        : 1;
      const width = Math.max(
        (reducedFlash ? 0.55 : 0.85) * entry.widthMul * birthWidth * coolWidth,
        entry.thermalClass ? Math.min(1.3, cameraFloor || 0) : (cameraFloor || 0),
      );
      if (entry.thermalClass) {
        // HDR color is reduced on the actual retained geometry, not just on the spark sprites.
        const intensity = (0.24 + 0.76 * birth) * (reducedFlash ? 0.42 : 1);
        this._writeStyle(entry, intensity);
      }
      // Compare final render-space inputs so a moving muzzle, a changed zoom
      // floor or an origin shift still redraws even on a repeated sim receipt.
      // Time-dependent light runs in the shader independently of the quad.
      const thermal = !!entry.thermalClass;
      if (!viewChanged && entry.quadValid && entry.quadAx === ax && entry.quadAz === az
          && entry.quadBx === bx && entry.quadBz === bz && entry.quadY === ay && entry.quadToY === by
          && entry.quadWidth === width && entry.quadStopping === entry.stopping
          && entry.quadThermal === thermal && entry.quadReduced === reducedFlash) continue;
      const hadPose = entry.quadValid;
      entry.quadValid = true;
      entry.quadAx = ax; entry.quadAz = az;
      entry.quadBx = bx; entry.quadBz = bz;
      entry.quadY = ay; entry.quadToY = by; entry.quadWidth = width;
      entry.quadStopping = entry.stopping;
      entry.quadThermal = thermal; entry.quadReduced = reducedFlash;
      const run = Math.hypot(bx - ax, bz - az);
      const length = Math.max(0.01, by === ay ? run : Math.hypot(run, by - ay));
      this._mark(0, entry.slot);
      const nx = run > 1e-8 ? -(bz - az) / run : 0, nz = run > 1e-8 ? (bx - ax) / run : 1;
      const across = entry.across;
      if (mix > 0) {
        // One width axis for the entire ray, perpendicular to both its travel
        // and the sightline. Use the previous side when looking down the bore.
        const ray = this._ray.set(bx - ax, by - ay, bz - az);
        const sight = this._towardEye.set(eye.x - ax, eye.y - ay, eye.z - az);
        const facing = this._facing.crossVectors(ray, sight);
        if (facing.lengthSq() <= 1e-12 * ray.lengthSq() * sight.lengthSq()) {
          if (hadPose) facing.copy(across).projectOnPlane(ray);
          if (!hadPose || facing.lengthSq() < 1e-12) facing.set(nx, 0, nz);
        }
        facing.normalize();
        // The two signs describe the same ribbon. Blend on the short arc
        // from overhead, then keep vertex order as the eye crosses the ray.
        const alignment = facing.x * nx + facing.z * nz;
        // At the horizon either sign is equally close to the old width.
        // Keep the same one while blending through a shallow dive.
        if ((hadPose && Math.abs(alignment) < .1 ? facing.dot(across) : alignment) < 0) facing.negate();
        if (mix < 1) {
          facing.multiplyScalar(mix);
          facing.x += nx * (1 - mix);
          facing.z += nz * (1 - mix);
          facing.normalize();
        }
        if (hadPose && facing.dot(across) < 0) facing.negate();
        across.copy(facing);
      } else across.set(nx, 0, nz);
      const start = entry.slot * 4;
      this._quad(this.core.geometry.attributes.position, start, ax, ay, az, bx, by, bz, across, width);
      this._quad(this.halo.geometry.attributes.position, start, ax, ay - 0.01, az, bx, by - 0.01, bz, across,
        width * (thermal ? 4.0 : 3.4));
      // The aperture stays at zero. Both contacts carry true world length
      // so a moving target never stretches the packet wavelength.
      const axial = this.geometry.attributes.aSfAxial;
      axial.setX(start + 2, length);
      axial.setX(start + 3, length);
    }
    this._commit();
    this.group.visible = this.activeCount > 0;
    return this.activeCount;
  }

  clear() {
    for (const entry of this._entries) {
      if (entry.active) this._release(entry);
    }
    this._combatEpoch = this._combatSequence = 0;
  }

  dispose() {
    this.clear();
    if (this.group.parent) this.group.parent.remove(this.group);
    unregisterDynamicBufferOwner(this._owner);
    this.core.geometry.dispose();
    this.halo.geometry.dispose();
    this.coreMaterial.dispose();
    this.haloMaterial.dispose();
  }

  _claimEntry(key) {
    let entry = null;
    for (let i = 0; i < this._entries.length; i++) {
      if (!this._entries[i].active) {
        entry = this._entries[i];
        break;
      }
    }
    if (!entry) {
      entry = this._entries[0];
      for (let i = 1; i < this._entries.length; i++) {
        if (this._entries[i].lastSeen < entry.lastSeen) entry = this._entries[i];
      }
      this._release(entry);
    }
    entry.active = true;
    entry.key = key;
    entry.stopping = false;
    entry.stopAt = -Infinity;
    this._byKey.set(key, entry);
    this.activeCount++;
    return entry;
  }

  _release(entry) {
    if (!entry || !entry.active) return;
    this._byKey.delete(entry.key);
    entry.active = false;
    entry.quadValid = false;
    entry.key = null;
    entry.ownerId = null;
    entry.ownerGeneration = null;
    entry.beamBurst = null;
    entry.packetSequence = 0;
    entry.packetTick = -1;
    entry.weaponId = null;
    entry.thermalClass = 0;
    entry.lastSeen = -Infinity;
    entry.bornAt = -Infinity;
    entry.stopping = false;
    entry.explicitStop = false;
    entry.stopAt = -Infinity;
    this.activeCount = Math.max(0, this.activeCount - 1);
    this._mark(0, entry.slot);
    const span = this._poses.stride * 4;
    this._poses.array.fill(0, entry.slot * span, (entry.slot + 1) * span);
    this._writeStyle(entry);
    this._commit();
    this.group.visible = this.activeCount > 0;
  }

  _beginRelease(entry, timeS, explicitStop = false) {
    if (!entry || !entry.active || entry.stopping) return;
    entry.stopping = true;
    entry.explicitStop = explicitStop;
    entry.stopAt = finiteOr(timeS, entry.lastSeen);
    this._writeStyle(entry);
    this._commit();
  }

  _writeStyle(entry, gain = null) {
    const { array: data, stride } = this._styles;
    const start = entry.slot * 4 * stride;
    const cr = gain === null ? data[start] : Math.fround(entry.coreR * gain);
    const cg = gain === null ? data[start + 1] : Math.fround(entry.coreG * gain);
    const cb = gain === null ? data[start + 2] : Math.fround(entry.coreB * gain);
    const hr = gain === null ? data[start + 3] : Math.fround(entry.haloR * gain);
    const hg = gain === null ? data[start + 4] : Math.fround(entry.haloG * gain);
    const hb = gain === null ? data[start + 5] : Math.fround(entry.haloB * gain);
    const born = Math.fround(finiteOr(entry.bornAt, 0));
    const stop = Math.fround(finiteOr(entry.stopAt, -1));
    if (data[start] === cr && data[start + 1] === cg && data[start + 2] === cb
        && data[start + 3] === hr && data[start + 4] === hg && data[start + 5] === hb
        && data[start + 6] === born && data[start + 7] === stop && data[start + 8] === entry.thermalClass) return;
    this._mark(1, entry.slot);
    for (let i = start; i < start + 4 * stride; i += stride) {
      data[i] = cr; data[i + 1] = cg; data[i + 2] = cb;
      data[i + 3] = hr; data[i + 4] = hg; data[i + 5] = hb;
      data[i + 6] = born; data[i + 7] = stop; data[i + 8] = entry.thermalClass;
    }
  }

  _quad(position, start, ax, ay, az, bx, by, bz, across, width) {
    const hx = across.x * width * 0.5, hy = across.y * width * 0.5, hz = across.z * width * 0.5;
    position.setXYZ(start, ax + hx, ay + hy, az + hz);
    position.setXYZ(start + 1, ax - hx, ay - hy, az - hz);
    position.setXYZ(start + 2, bx - hx, by - hy, bz - hz);
    position.setXYZ(start + 3, bx + hx, by + hy, bz + hz);
  }

  _mark(binding, slot) {
    if (this._owner) {
      assertDynamicBufferOwnerWritable(this._owner);
      markDynamicBufferItems(this._owner, binding, slot * 4, 4);
    } else this._direct[binding].mark(slot * 4, 4);
    this._dirty = true;
  }

  _commit() {
    if (!this._dirty) return;
    // Indexed quads keep stable seats. The active slot may be the very last.
    if (this._owner) commitDynamicBufferOwner(this._owner, this._poses.count);
    else {
      this._direct[0].flush();
      this._direct[1].flush();
    }
    this._dirty = false;
  }
}
