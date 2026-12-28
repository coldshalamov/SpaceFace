import * as THREE from 'three';
import {
  createFracturedDebrisGeometry, installDebrisVariantAttribute, decorateDebrisMaterial,
  resolveDebrisFinish,
} from './deepFieldPresentation.js';
import { getReadyRockSurfaceTextures, waitForRockSurfaceLibraryReady } from './rockSurfaceLibrary.js';
import { resolveSectorWind, lerpedWindUniforms } from './sectorWind.js';
import { WAKE_ENGAGE_SPEED_RATIO, WAKE_FULL_SPEED_RATIO } from './hullDustWake.js';
import { CAMERA_ZOOM_MAX, PHYSICS_EARNED_SPEED_ZOOM_MAX, CONTEXT_ZOOM_MAX, BOOST_CAMERA_ZOOM_TARGET } from './camera.js';
import { stampOpeningSubmissionPackage } from './openingSubmissionPlan.js';
import { installSpaceBackgroundFrameCoordinateBridge } from './spaceBackgroundFrameCoordinates.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from './sharedMaterialRoles.js';
import { canonicalizeSurfaceProgramFamilyKey } from './illustratedSurface.js';
import { backdropSuppressed } from './backdropSuppression.js';

// renderer.js imports this module before it constructs SpaceBackground. Install the coordinate
// adapter at that boundary so every ordinary browser/Electron route receives the same fix.
installSpaceBackgroundFrameCoordinateBridge();

const PALETTE_LERP_SECONDS = 1.5;
const FALLBACK_DUST = '#35406a';
const ROCK_BASE = 0xb4aea3;

// Quiet orbital remnants, all well below the playable plane. Stars and celestial landmarks own
// the composition; these sparse, small opaque chips only give a secondary depth cue. Keep the
// authored mesh surface, but stop paying for a permanent foreground-looking asteroid belt.
//
// The wrap tile is frozen for the life of the field. Growing it at runtime (the old 1.2× zoom
// steps) scaled every chip and changed the wrap period, so the whole belt vanished and came back
// in a new arrangement the instant speed-zoom crossed a step — both arrow-key cruise and idle
// sit on opposite sides of that line. Size the cell for CAMERA_ZOOM_MAX up front instead.
export const PARALLAX_WRAP_ZOOM_CAP = CAMERA_ZOOM_MAX * PHYSICS_EARNED_SPEED_ZOOM_MAX
  * (1 + CONTEXT_ZOOM_MAX) * BOOST_CAMERA_ZOOM_TARGET;
export const PARALLAX_WRAP_FOV_DEG = 50;
export const PARALLAX_WRAP_TILT_DEG = 60;
export const PARALLAX_WRAP_ASPECT = 4;
const PARALLAX_TILE_MARGIN = 1.12 / 0.78; // keep the shader's edge-shrink zone offscreen

export function requiredParallaxWrapTile({
  y = 0,
  zoom = PARALLAX_WRAP_ZOOM_CAP,
  fov = PARALLAX_WRAP_FOV_DEG,
  tilt = PARALLAX_WRAP_TILT_DEG,
  aspect = PARALLAX_WRAP_ASPECT,
  margin = PARALLAX_TILE_MARGIN,
} = {}) {
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : PARALLAX_WRAP_ZOOM_CAP;
  const fovDeg = Number.isFinite(fov) ? fov : PARALLAX_WRAP_FOV_DEG;
  const tiltDeg = Number.isFinite(tilt) ? tilt : PARALLAX_WRAP_TILT_DEG;
  const asp = Number.isFinite(aspect) && aspect > 0 ? aspect : PARALLAX_WRAP_ASPECT;
  const halfFovRad = Math.max(4, fovDeg * 0.5) * Math.PI / 180;
  const tiltRad = tiltDeg * Math.PI / 180;
  const sideTan = Math.tan(halfFovRad);
  const height = z * Math.sin(tiltRad) + Math.abs(Number(y) || 0);
  const denominator = Math.max(0.05, Math.sin(tiltRad) - sideTan * Math.cos(tiltRad));
  const halfSide = sideTan * asp * height / denominator;
  const lookReach = Math.abs(-z * Math.cos(tiltRad)
    + height * (Math.cos(tiltRad) + sideTan * Math.sin(tiltRad)) / denominator);
  return Math.max(halfSide, lookReach) * (Number.isFinite(margin) && margin > 0 ? margin : PARALLAX_TILE_MARGIN) * 2;
}

function wrapTileForZoom(authored, y, zoomCap) {
  const need = requiredParallaxWrapTile({ y, zoom: zoomCap });
  return Math.max(authored, Math.ceil(need / 40) * 40);
}
function freezeWrapTile(authored, y) {
  return wrapTileForZoom(authored, y, PARALLAX_WRAP_ZOOM_CAP);
}

// The wrap cell can be 18 km across while the overhead picture is only a
// few hundred metres wide. Walk back to the last possible on-screen chip.
// Trimming only the tail preserves the immutable instance buffers, shader
// phase, palette and draw order. Most overhead views miss whole bands.
function chipDrawCount(layer, planes, x, z, worldX, worldZ) {
  const { mesh, tile, factor, reach, windUniforms, windPhase } = layer;
  const positions = mesh.instanceMatrix.array;
  const dx = Math.fround(Math.fround(worldX) * Math.fround(factor));
  const dz = Math.fround(Math.fround(worldZ) * Math.fround(factor));
  // Include rounding of the GLSL wrap and projection. At the seam the
  // shader has already shrunk the chip to zero on both sides.
  let pad = reach + 0.1 + (Math.abs(dx) + Math.abs(dz)) * 1e-6;
  let wx = 0, wz = 0;
  if (windUniforms) {
    wx = Math.fround(windUniforms.travel.value.x);
    wz = Math.fround(windUniforms.travel.value.y);
    // A streak stretches the rotated offsets, never the centre. Include
    // both its full length and float rounding at the fastest shear rate.
    pad += 5 * reach * windUniforms.streakAmount.value + (Math.abs(wx) + Math.abs(wz)) * 2e-6;
  }
  const period = 1 / tile;
  outer: for (let i = mesh.instanceMatrix.count - 1; i >= 0; --i) {
    const j = i * 16 + 12;
    let u = positions[j] - dx, v = positions[j + 2] - dz;
    if (windPhase) {
      const shear = 0.6 + 0.8 * windPhase.array[i];
      u -= wx * shear;
      v -= wz * shear;
    }
    const cx = x + u - Math.floor(u * period + 0.5) * tile;
    const cz = z + v - Math.floor(v * period + 0.5) * tile;
    const cy = positions[j + 1];
    for (let p = 0; p < 6; ++p) {
      const plane = planes[p], n = plane.normal;
      if (cx * n.x + cy * n.y + cz * n.z + plane.constant < -pad) continue outer;
    }
    return i + 1;
  }
  return 0;
}
// The chip populations were authored at the 330 WU ceiling. A larger manual ceiling enlarges the
// frozen wrap cell, so scale each band's count with cell area to keep the on-screen density the
// same as before at the default chase view.
const PARALLAX_DENSITY_REFERENCE_ZOOM_CAP = 330 * PHYSICS_EARNED_SPEED_ZOOM_MAX
  * (1 + CONTEXT_ZOOM_MAX) * BOOST_CAMERA_ZOOM_TARGET;
function chipBand({ count, factor, authoredTile, y, yJitter, radius0, radius1 }) {
  const tile = freezeWrapTile(authoredTile, y);
  const referenceTile = wrapTileForZoom(authoredTile, y, PARALLAX_DENSITY_REFERENCE_ZOOM_CAP);
  const scale = tile / referenceTile;
  return {
    count: Math.max(count, Math.round(count * scale * scale)),
    factor, tile, y, yJitter, radius0, radius1,
  };
}

const FAR = chipBand({ count: 48, factor: 0.12, authoredTile: 2400, y: -246, yJitter: 26, radius0: 0.8, radius1: 4 });
const MID = chipBand({ count: 128, factor: 0.24, authoredTile: 2000, y: -100, yJitter: 16, radius0: 0.25, radius1: 1.2 });
const NEAR = chipBand({ count: 48, factor: 0.40, authoredTile: 2000, y: -60, yJitter: 10, radius0: 0.05, radius1: 0.2 });
// Row 427 — the above-plane sheet. Tiny grains a little over the flight plane read as passable
// near-field dust: they streak past the hull (highest parallax factor of any band) and are far
// too small to read as obstacles. This is the layer that keeps empty-black frames honest.
const DRIFT = chipBand({ count: 64, factor: 0.58, authoredTile: 2200, y: 34, yJitter: 22, radius0: 0.03, radius1: 0.14 });
export const PARALLAX_BANDS = { far: FAR, mid: MID, near: NEAR, drift: DRIFT };

const MID_LOW_COUNT = Math.max(1, Math.floor(MID.count * 0.5));
const MID_SPIN_AXIS_ATTRIBUTE = 'aParallaxSpinAxis';
const MID_SPIN_PARAMS_ATTRIBUTE = 'aParallaxSpinParams';
const MID_SPIN_SHADER_KEY = 'spaceface-parallax-mid-debris-gpu-spin-v2';
const INSTANCE_WRAP_SHADER_KEY = 'spaceface-parallax-instance-wrap-v2';
// inf-belt-wind: only the DRIFT sheet (the near-field dust above the flight plane) rides the
// sector wind — far/mid/near chips are geology, not weather, and stay put.
const DRIFT_WIND_ATTRIBUTE = 'aParallaxWindPhase';
const DRIFT_WIND_SHADER_KEY = 'spaceface-parallax-drift-wind-v2';
const EMPTY_OBJECT = {};

export function driftStreakAmount(speed, maxSpeed, reduced) {
  if (reduced || !(maxSpeed > 0) || !Number.isFinite(speed)) return 0;
  return THREE.MathUtils.clamp((speed / maxSpeed - WAKE_ENGAGE_SPEED_RATIO)
    / (WAKE_FULL_SPEED_RATIO - WAKE_ENGAGE_SPEED_RATIO), 0, 1);
}

let active = null;

export function init(scene, state, bus, initialPalette) {
  if (active) active.dispose();
  active = new ParallaxLayers(scene, state, bus, initialPalette);
  return active;
}

export function update(dt) {
  if (active) active.update(dt);
}

export function syncBackdropVisibility() {
  return active?.syncBackdropVisibility() === true;
}

export function dispose() {
  if (!active) return;
  active.dispose();
  active = null;
}

export function seatReadyRockSurfaceTextures() {
  if (active) active.seatReadyRockSurfaceTextures();
}

export function activeGroups() {
  return active ? active.groups : [];
}

/** GLSL-equivalent scalar wrap, exported for continuity tests and diagnostics. */
export function wrapParallaxCoordinate(base, globalFocus, factor, tile) {
  const period = Number.isFinite(tile) && tile > 0 ? tile : 1;
  const value = (Number.isFinite(base) ? base : 0)
    - (Number.isFinite(globalFocus) ? globalFocus : 0) * (Number.isFinite(factor) ? factor : 0);
  const half = period * 0.5;
  return ((value + half) % period + period) % period - half;
}

/** Authored centers already live in the frozen wrap cell. Kept so older callers stay identity. */
export function parallaxDistributionCoordinate(base, authoredTile, effectiveTile) {
  void authoredTile;
  void effectiveTile;
  return Number.isFinite(base) ? base : 0;
}

class ParallaxLayers {
  constructor(scene, state, bus, initialPalette) {
    this.scene = scene;
    this.state = state || {};
    this.bus = bus || null;
    this.groups = [];
    this._layers = [];
    this._bandMaterials = [];

    this._colorStart = new THREE.Color();
    this._colorTarget = new THREE.Color();
    this._colorCurrent = new THREE.Color();
    this._colorScratch = new THREE.Color();
    this._rockBase = new THREE.Color(ROCK_BASE);
    this._paletteIdentity = initialPalette || readPalette(this.state);
    resolvePaletteColor(this._colorCurrent, this._paletteIdentity);
    this._colorStart.copy(this._colorCurrent);
    this._colorTarget.copy(this._colorCurrent);
    this._paletteElapsed = PALETTE_LERP_SECONDS;
    this._paletteActive = false;
    // Color and physical finish share the existing sector transition; rocks never morph or respawn.
    this._finishTarget = resolveDebrisFinish(this._paletteIdentity);
    this._finishStart = { ...this._finishTarget };
    this._finishCurrent = { ...this._finishTarget };

    this._matrix = new THREE.Matrix4();
    this._chipFrustum = new THREE.Frustum();
    this._pos = new THREE.Vector3();
    this._quat = new THREE.Quaternion();
    this._scale = new THREE.Vector3();
    this._euler = new THREE.Euler();

    this._qualityLow = null;
    this._motionReduce = null;

    this._chipTemplate = createFracturedDebrisGeometry(true);
    this._sharedMaps = getReadyRockSurfaceTextures();
    this._disposed = false;
    if (!this._sharedMaps) {
      waitForRockSurfaceLibraryReady().then((maps) => {
        // A resolution that lands after dispose() must not stamp maps onto the dead instance.
        if (maps && !this._sharedMaps && !this._disposed) {
          this._seatRockSurfaceMaps(maps);
        }
      }).catch(() => {});
    }

    this._debrisSpinUniforms = {
      primaryTime: { value: 0 },
      tailTime: { value: 0 },
    };

    // The weather follows the same short-arc transition as the sector palette.
    this._windFrom = resolveSectorWind(this._paletteIdentity);
    this._windTo = this._windFrom;
    this._windUniform = lerpedWindUniforms(this._windFrom, this._windTo, 1);

    this._createFarDust();
    this._createMidDebris();
    this._createNearMotes();
    this._createDriftSheet();
    this._syncQuality();
    this._applyPaletteColor(this._colorCurrent);
  }

  syncBackdropVisibility() {
    if (backdropSuppressed()) {
      if (!this._suppressedGroups) {
        this._suppressedGroups = this.groups.filter(group => group.visible !== false);
        for (const group of this._suppressedGroups) group.visible = false;
      }
      return true;
    }
    if (this._suppressedGroups) {
      for (const group of this._suppressedGroups) group.visible = true;
      this._suppressedGroups = null;
    }
    return false;
  }

  update(dt) {
    if (this.syncBackdropVisibility()) return;
    const frameDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    // Late rock-surface arrival (first boot): the constructor raced the library decode and the
    // chips were built bare. Seat the shared, frozen maps in place — no respawn, no re-init.
    if (!this._sharedMaps) this._seatRockSurfaceMaps(getReadyRockSurfaceTextures());
    this._detectPaletteChange();
    this._syncQuality();

    // Camera focus is frame-local. Procedural membership must be sampled in galactic-global space,
    // while each finite draw group remains centered on the local camera. Moving the whole group with
    // a modulo used to make every asteroid teleport together at a tile seam and made a rebase select
    // an unrelated field. The shader now wraps every instance independently from global focus.
    const camera = this.state.camera || EMPTY_OBJECT;
    const focus = camera.focus || camera.obj && camera.obj.position || null;
    const localX = focus && Number.isFinite(focus.x) ? focus.x : 0;
    const localZ = focus && Number.isFinite(focus.z) ? focus.z : 0;
    const origin = this.state.world && this.state.world.frameOrigin || EMPTY_OBJECT;
    const worldX = localX + (Number.isFinite(origin.x) ? origin.x : 0);
    const worldZ = localZ + (Number.isFinite(origin.z) ? origin.z : 0);

    const eye = camera.obj;
    let planes = null;
    if (eye?.isCamera) {
      eye.updateWorldMatrix(true, false);
      this._matrix.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
      planes = this._chipFrustum.setFromProjectionMatrix(this._matrix, eye.coordinateSystem, eye.reversedDepth).planes;
    }
    // Finish the weather handoff before testing the same positions the GPU sees.
    this._updatePalette(frameDt);
    this._updateDebris(frameDt);
    const drift = this._driftWindUniforms;
    // A new heading affects only this step. Reapplying it to the whole session
    // would fling grains across the sky at a late sector crossing, even when paused.
    if (!this._motionReduce) {
      drift.travel.value.x += this._windUniform.x * frameDt;
      drift.travel.value.y += this._windUniform.z * frameDt;
    }
    const hull = this.state.entities?.get?.(this.state.playerId);
    const vx = hull?.vel?.x ?? 0;
    const vz = hull?.vel?.z ?? 0;
    const speed = Math.hypot(vx, vz);
    const direction = drift.streakDirection.value;
    if (speed > 0 && Number.isFinite(speed)) direction.set(vx / speed, vz / speed);
    else direction.set(0, 0);
    drift.streakAmount.value = driftStreakAmount(speed, hull?.maxSpeed, this._motionReduce);
    for (let i = 0; i < this._layers.length; i++) {
      const layer = this._layers[i];
      layer.group.position.x = localX;
      layer.group.position.z = localZ;
      layer.motionUniforms.worldFocus.value.set(worldX, worldZ);
      const mesh = layer.mesh;
      mesh.count = planes ? chipDrawCount(layer, planes, localX, localZ, worldX, worldZ) : mesh.instanceMatrix.count;
      mesh.visible = mesh.count !== 0;
    }
  }

  dispose() {
    this._disposed = true;
    for (let i = 0; i < this.groups.length; i++) {
      const group = this.groups[i];
      if (this.scene) this.scene.remove(group);
      disposeGroup(group, this._sharedMaps);
    }
    this.groups.length = 0;
    this._layers.length = 0;
    this._bandMaterials.length = 0;
    if (this._chipTemplate) {
      this._chipTemplate.dispose();
      this._chipTemplate = null;
    }
  }

  _createFarDust() {
    const band = this._spawnChipBand({
      spec: FAR,
      name: 'Parallax_FarDust',
      layer: 'farDust',
      renderOrder: -9,
      seed: 0x17a2c9,
      colorMul: 0.16,
      spin: false,
    });
    this._farGroup = band.group;
    this._farMesh = band.mesh;
  }

  _createMidDebris() {
    const band = this._spawnChipBand({
      spec: MID,
      name: 'Parallax_MidDebris',
      layer: 'midDebris',
      renderOrder: -6,
      seed: 0x47a2e1,
      colorMul: 0.24,
      spin: true,
    });
    this._midGroup = band.group;
    this._debrisMesh = band.mesh;
  }

  _createNearMotes() {
    const band = this._spawnChipBand({
      spec: NEAR,
      name: 'Parallax_NearSpeedMotes',
      layer: 'nearSpeedMotes',
      renderOrder: 2,
      seed: 0xe147ac,
      colorMul: 0.30,
      spin: true,
    });
    this._nearGroup = band.group;
    this._nearMesh = band.mesh;
  }

  _createDriftSheet() {
    this._driftWindUniforms = {
      travel: { value: new THREE.Vector2() },
      streakDirection: { value: new THREE.Vector2() },
      streakAmount: { value: 0 },
    };
    const band = this._spawnChipBand({
      spec: DRIFT,
      name: 'Parallax_DriftSheet',
      layer: 'driftSheet',
      renderOrder: 3,
      seed: 0x9d3f17,
      colorMul: 0.34,
      spin: true,
      windUniforms: this._driftWindUniforms,
    });
    this._driftGroup = band.group;
    this._driftMesh = band.mesh;
  }

  _spawnChipBand({ spec, name, layer, renderOrder, seed, colorMul, spin, windUniforms }) {
    const group = new THREE.Group();
    group.name = name;
    group.renderOrder = renderOrder;
    group.userData.layer = layer;
    group.userData.factor = spec.factor;
    group.userData.tileSize = spec.tile;
    group.userData.baseCount = spec.count;
    group.userData.activeCount = spec.count;

    const motionUniforms = {
      worldFocus: { value: new THREE.Vector2() },
      factor: { value: spec.factor },
      authoredTile: { value: spec.tile },
      tile: { value: spec.tile },
    };
    const material = createChipMaterial(this._sharedMaps, colorMul);
    configureParallaxBandGpuMotion(
      material,
      motionUniforms,
      spin ? this._debrisSpinUniforms : null,
      windUniforms || null,
    );

    decorateDebrisMaterial(material, spin);
    // Keep the original 80 facets on the 4 WU stones. The other three
    // bands top out at 1.2 WU. Their fixed 20-face solids never switch
    // under zoom, so no grit pops in and out during a swing.
    const geometry = spec === FAR ? createFracturedDebrisGeometry() : this._chipTemplate.clone();
    installDebrisVariantAttribute(geometry, spec.count);
    let spinAxes = null;
    let spinParams = null;
    if (spin) {
      spinAxes = new THREE.InstancedBufferAttribute(new Float32Array(spec.count * 3), 3)
        .setUsage(THREE.StaticDrawUsage);
      spinParams = new THREE.InstancedBufferAttribute(new Float32Array(spec.count * 3), 3)
        .setUsage(THREE.StaticDrawUsage);
      geometry.setAttribute(MID_SPIN_AXIS_ATTRIBUTE, spinAxes);
      geometry.setAttribute(MID_SPIN_PARAMS_ATTRIBUTE, spinParams);
    }
    let windPhase = null;
    if (windUniforms) {
      // Per-grain shear phase: the sheet drifts along the wind at staggered rates instead of
      // marching in lockstep (a lockstep sheet reads as a conveyor, not weather).
      windPhase = new THREE.InstancedBufferAttribute(new Float32Array(spec.count), 1)
        .setUsage(THREE.StaticDrawUsage);
      geometry.setAttribute(DRIFT_WIND_ATTRIBUTE, windPhase);
    }

    const mesh = new THREE.InstancedMesh(geometry, material, spec.count);
    mesh.name = `${name}_Instances`;
    mesh.renderOrder = renderOrder;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    group.add(mesh);

    const colors = new Float32Array(spec.count * 3);
    const rnd = makeRand(seed);

    for (let i = 0; i < spec.count; i++) {
      const x = (rnd() - 0.5) * spec.tile;
      const z = (rnd() - 0.5) * spec.tile;
      // A broken inclined belt crosses the high freight route and dives
      // below the harbour. Bake the height at spawn, preserving all seeds.
      const jitter = (rnd() - 0.5) * spec.yJitter;
      const y = spec === FAR
        ? (i % 3 ? -1 : 1) * (207 + 25 * Math.sin((x - z) * 0.004) + jitter)
        : spec.y + jitter;
      const r = rnd();
      const radius = spec.radius0 + r * r * r * (spec.radius1 - spec.radius0);
      const squat = 0.55 + rnd() * 0.7;
      const stretch = 0.7 + rnd() * 0.85;

      this._pos.set(x, y, z);
      this._euler.set(rnd() * Math.PI, rnd() * Math.PI * 2, rnd() * Math.PI);
      this._quat.setFromEuler(this._euler);
      this._scale.set(radius * stretch, radius * squat, radius);
      this._matrix.compose(this._pos, this._quat, this._scale);
      mesh.setMatrixAt(i, this._matrix);

      const shade = 0.72 + rnd() * 0.4;
      colors[i * 3] = shade;
      colors[i * 3 + 1] = shade * (0.94 + rnd() * 0.08);
      colors[i * 3 + 2] = shade * (0.86 + rnd() * 0.12);

      if (spinAxes && spinParams) {
        let ax = rnd() * 2 - 1;
        let ay = rnd() * 2 - 1;
        let az = rnd() * 2 - 1;
        const len = Math.hypot(ax, ay, az) || 1;
        const offset = i * 3;
        spinAxes.array[offset] = ax / len;
        spinAxes.array[offset + 1] = ay / len;
        spinAxes.array[offset + 2] = az / len;
        spinParams.array[offset] = rnd() * Math.PI * 2;
        spinParams.array[offset + 1] = 0.02 + rnd() * 0.08;
        spinParams.array[offset + 2] = layer === 'midDebris' && i >= MID_LOW_COUNT ? 1 : 0;
      }
      if (windPhase) windPhase.array[i] = rnd();
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor = new THREE.InstancedBufferAttribute(colors, 3).setUsage(THREE.StaticDrawUsage);

    this.scene.add(group);
    this.groups.push(group);
    // The greater of the two maximum axis scales bounds every rotation.
    const reach = geometry.boundingSphere.radius * spec.radius1 * 1.55;
    this._layers.push({ group, mesh, reach, factor: spec.factor, tile: spec.tile, y: spec.y, effTile: spec.tile,
      motionUniforms, windUniforms, windPhase });
    this._bandMaterials.push({ material, colorMul });
    return { group, mesh, motionUniforms };
  }

  seatReadyRockSurfaceTextures() {
    if (this._sharedMaps) return;
    const maps = getReadyRockSurfaceTextures();
    if (!maps) return;
    this._seatRockSurfaceMaps(maps);
  }

  // Wire the shared common-rock maps into the existing band materials, matching the texture
  // slots createChipMaterial fills when the library is already decoded at construction. The
  // palette finish keeps owning the roughness/metalness scalars (_applyPaletteColor wrote them
  // unconditionally at construction), so only the map slots are seated. Forcing needsUpdate
  // here would re-link each band program inside the next presented pass; the neutral constructor
  // textures below make that rekey unnecessary.
  _seatRockSurfaceMaps(maps) {
    if (!maps) return;
    this._sharedMaps = maps;
    for (let i = 0; i < this._bandMaterials.length; i++) {
      const material = this._bandMaterials[i] && this._bandMaterials[i].material;
      if (!material) continue;
      material.map = maps.baseColor || null;
      material.normalMap = maps.normal || null;
      material.roughnessMap = maps.orm || null;
      material.metalnessMap = maps.orm || null;
      material.aoMap = maps.orm || null;
    }
    this._publishOpeningSubmissionPackages();
  }

  _syncQuality() {
    const video = this.state.settings && this.state.settings.video || EMPTY_OBJECT;
    const low = video.particleQuality === 'low';
    const motionReduce = video.motionReduce === true;
    if (low === this._qualityLow && motionReduce === this._motionReduce) return;
    this._qualityLow = low;
    this._motionReduce = motionReduce;

    // This small static population fits every tier. Quality/reduced-motion changes must not
    // blink half the scenery out of existence; reduced motion changes animation, not membership.
    const farCount = FAR.count;
    const midCount = MID.count;
    const nearCount = NEAR.count;
    const driftCount = DRIFT.count;

    if (this._farMesh) {
      this._farMesh.count = farCount;
      if (this._farGroup) this._farGroup.userData.activeCount = farCount;
    }
    if (this._debrisMesh) {
      this._debrisMesh.count = midCount;
      if (this._midGroup) this._midGroup.userData.activeCount = midCount;
    }
    if (this._nearMesh) {
      this._nearMesh.count = nearCount;
      if (this._nearGroup) this._nearGroup.userData.activeCount = nearCount;
    }
    if (this._driftMesh) {
      this._driftMesh.count = driftCount;
      if (this._driftGroup) this._driftGroup.userData.activeCount = driftCount;
    }
    this._publishOpeningSubmissionPackages();
  }

  _publishOpeningSubmissionPackages() {
    for (const layer of this._layers) {
      const group = layer && layer.group;
      const mesh = group && group.children && group.children.find((child) => child && child.isInstancedMesh);
      if (!group || !mesh) continue;
      const geometry = mesh.geometry;
      const material = mesh.material;
      stampOpeningSubmissionPackage(group, {
        schema: 'spaceface.parallaxProducerManifest.v1',
        producer: `parallax:${group.name}`,
        version: 4,
        layer: group.userData.layer || group.name,
        factor: Number(group.userData.factor) || 0,
        tileSize: Number(group.userData.tileSize) || 0,
        wrapMode: 'per-instance-global-focus',
        tileFrozen: true,
        baseCount: Number(group.userData.baseCount) || 0,
        activeCount: Number(group.userData.activeCount) || 0,
        geometryAttributes: geometry ? Object.keys(geometry.attributes || {}).sort() : [],
        geometryDrawRange: geometry && geometry.drawRange
          ? {
            start: Number(geometry.drawRange.start) || 0,
            count: Number(geometry.drawRange.count) || 0,
          }
          : null,
        materialType: material && material.type || null,
        materialCustomProgramKey: material && typeof material.customProgramCacheKey === 'function'
          ? (() => { try { return String(material.customProgramCacheKey() || ''); } catch (_) { return ''; } })()
          : '',
      }, {
        producer: `parallax:${group.name}`,
        assetId: group.userData.assetId || group.name,
        replace: true,
      });
    }
  }

  _detectPaletteChange() {
    const palette = readPalette(this.state);
    if (!palette || palette === this._paletteIdentity) return;
    this._paletteIdentity = palette;
    this._finishStart.roughness = this._finishCurrent.roughness;
    this._finishStart.metalness = this._finishCurrent.metalness;
    this._finishStart.normalStrength = this._finishCurrent.normalStrength;
    this._finishTarget = resolveDebrisFinish(palette);
    this._colorStart.copy(this._colorCurrent);
    resolvePaletteColor(this._colorTarget, palette);
    // The weather hands over with the sky: the sheet's wind swings on the short arc between
    // the outgoing and incoming sector's own wind, at the same eased 1.5 s transition.
    this._windFrom = { dirX: this._windUniform.x / (this._windUniform.speedWuPerS || 1),
      dirZ: this._windUniform.z / (this._windUniform.speedWuPerS || 1),
      speedWuPerS: this._windUniform.speedWuPerS };
    this._windTo = resolveSectorWind(palette);
    this._paletteElapsed = 0;
    this._paletteActive = true;
  }

  _updatePalette(dt) {
    if (!this._paletteActive) return;
    this._paletteElapsed = Math.min(PALETTE_LERP_SECONDS, this._paletteElapsed + dt);
    const rawT = PALETTE_LERP_SECONDS > 0 ? this._paletteElapsed / PALETTE_LERP_SECONDS : 1;
    const t = rawT * rawT * (3 - 2 * rawT);
    this._colorCurrent.lerpColors(this._colorStart, this._colorTarget, t);
    const from = this._finishStart;
    const to = this._finishTarget;
    this._finishCurrent.roughness = from.roughness + (to.roughness - from.roughness) * t;
    this._finishCurrent.metalness = from.metalness + (to.metalness - from.metalness) * t;
    this._finishCurrent.normalStrength = from.normalStrength + (to.normalStrength - from.normalStrength) * t;
    this._applyPaletteColor(this._colorCurrent);
    this._windUniform = lerpedWindUniforms(this._windFrom, this._windTo, t);
    if (rawT >= 1) {
      this._paletteActive = false;
      this._colorCurrent.copy(this._colorTarget);
      this._applyPaletteColor(this._colorCurrent);
      this._windUniform = lerpedWindUniforms(this._windTo, this._windTo, 1);
    }
  }

  _applyPaletteColor(color) {
    for (let i = 0; i < this._bandMaterials.length; i++) {
      const band = this._bandMaterials[i];
      this._colorScratch.copy(this._rockBase).lerp(color, 0.38).multiplyScalar(band.colorMul);
      band.material.color.copy(this._colorScratch);
      band.material.roughness = this._finishCurrent.roughness;
      band.material.metalness = this._finishCurrent.metalness;
      band.material.normalScale.setScalar(this._finishCurrent.normalStrength);
    }
  }

  _updateDebris(dt) {
    const uniforms = this._debrisSpinUniforms;
    if (!uniforms || dt <= 0 || this._motionReduce) return;
    // The draw prefix may be empty. Even a hidden chip keeps spinning.
    uniforms.primaryTime.value += dt;
    uniforms.tailTime.value += dt;
  }
}

let neutralSurfaceMaps = null;
function neutralChipSurfaceMaps() {
  if (neutralSurfaceMaps) return neutralSurfaceMaps;
  const texel = (rgba) => {
    const texture = new THREE.DataTexture(new Uint8Array(rgba), 1, 1, THREE.RGBAFormat);
    texture.needsUpdate = true;
    return texture;
  };
  neutralSurfaceMaps = {
    baseColor: texel([255, 255, 255, 255]),
    normal: texel([128, 128, 255, 255]),
    orm: texel([255, 128, 0, 255]),
  };
  neutralSurfaceMaps.baseColor.colorSpace = THREE.SRGBColorSpace;
  neutralSurfaceMaps.normal.colorSpace = THREE.NoColorSpace;
  neutralSurfaceMaps.orm.colorSpace = THREE.NoColorSpace;
  return neutralSurfaceMaps;
}

function createChipMaterial(maps, colorMul) {
  // Never toggle a map slot from null after the veil: that re-keys the shader and the
  // re-link lands in a presented pass. A neutral one-pixel surface keeps the program key
  // stable; the decoded rock textures then swap in as uniforms rather than a recompile.
  const surfaceMaps = maps || neutralChipSurfaceMaps();
  return stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: new THREE.Color(ROCK_BASE).multiplyScalar(colorMul),
    map: surfaceMaps.baseColor || null,
    normalMap: surfaceMaps.normal || null,
    normalScale: new THREE.Vector2(0.82, 0.82),
    roughnessMap: surfaceMaps.orm || null,
    metalnessMap: surfaceMaps.orm || null,
    aoMap: surfaceMaps.orm || null,
    roughness: maps ? 1 : 0.9,
    metalness: maps ? 1 : 0.05,
    envMapIntensity: 0.28,
    fog: true,
    transparent: false,
    depthWrite: true,
    depthTest: true,
  }), SHARED_MATERIAL_ROLE.ROCK);
}

function configureParallaxBandGpuMotion(material, motionUniforms, spinUniforms = null, windUniforms = null) {
  const originalOnBeforeCompile = material.onBeforeCompile;
  const originalProgramCacheKey = material.customProgramCacheKey();
  const spin = !!spinUniforms;
  const wind = !!windUniforms;

  material.onBeforeCompile = function parallaxBandGpuMotion(shader, renderer) {
    if (typeof originalOnBeforeCompile === 'function') originalOnBeforeCompile.call(this, shader, renderer);

    shader.uniforms.uParallaxWorldFocus = motionUniforms.worldFocus;
    shader.uniforms.uParallaxFactor = motionUniforms.factor;
    shader.uniforms.uParallaxTile = motionUniforms.tile;
    if (spin) {
      shader.uniforms.uParallaxPrimaryTime = spinUniforms.primaryTime;
      shader.uniforms.uParallaxTailTime = spinUniforms.tailTime;
    }
    if (wind) {
      shader.uniforms.uParallaxWindTravel = windUniforms.travel;
      shader.uniforms.uParallaxStreakDirection = windUniforms.streakDirection;
      shader.uniforms.uParallaxStreakAmount = windUniforms.streakAmount;
    }

    const declarations = [
      '#include <common>',
      'uniform vec2 uParallaxWorldFocus;',
      'uniform float uParallaxFactor;',
      'uniform float uParallaxTile;',
    ];
    if (spin) {
      declarations.push(
        `attribute vec3 ${MID_SPIN_AXIS_ATTRIBUTE};`,
        `attribute vec3 ${MID_SPIN_PARAMS_ATTRIBUTE};`,
        'uniform float uParallaxPrimaryTime;',
        'uniform float uParallaxTailTime;',
        'vec3 sfRotateParallaxDebris(vec3 point, vec3 axis, float angle) {',
        '  float c = cos(angle);',
        '  float s = sin(angle);',
        '  return point * c + cross(axis, point) * s + axis * dot(axis, point) * (1.0 - c);',
        '}',
      );
    }
    if (wind) {
      declarations.push(
        `attribute float ${DRIFT_WIND_ATTRIBUTE};`,
        'uniform vec2 uParallaxWindTravel;',
        'uniform vec2 uParallaxStreakDirection;',
        'uniform float uParallaxStreakAmount;',
      );
    }
    shader.vertexShader = replaceRequiredShaderSource(
      shader.vertexShader,
      '#include <common>',
      declarations.join('\n'),
      'common declarations',
    );

    if (spin) {
      shader.vertexShader = replaceRequiredShaderSource(
        shader.vertexShader,
        '#include <begin_vertex>',
        [
          '#include <begin_vertex>',
          `float sfParallaxTime = mix(uParallaxPrimaryTime, uParallaxTailTime, ${MID_SPIN_PARAMS_ATTRIBUTE}.z);`,
          `float sfParallaxAngle = ${MID_SPIN_PARAMS_ATTRIBUTE}.x + ${MID_SPIN_PARAMS_ATTRIBUTE}.y * sfParallaxTime;`,
          'transformed = sfRotateParallaxDebris(transformed, ' + MID_SPIN_AXIS_ATTRIBUTE + ', sfParallaxAngle);',
        ].join('\n'),
        'local vertex rotation',
      );
    }

    // Wrap + edge shrink run before project_vertex so the chip can be scaled into nothing as it
    // approaches the wrap-cell edge. A chip that dissolves before the boundary cannot pop across
    // it, and the empty region outside the cell can never show a chip vanishing mid-screen.
    // The drift sheet subtracts its sector wind (staggered per grain) inside the same wrap, so
    // weather rides the identical dissolve-at-the-boundary guarantee.
    const wrapLines = [
      '#include <begin_vertex>',
      'vec2 sfParallaxBaseCenter = instanceMatrix[3].xz;',
    ];
    if (wind) {
      wrapLines.push(
        `vec2 sfParallaxWindDrift = uParallaxWindTravel * (0.6 + 0.8 * ${DRIFT_WIND_ATTRIBUTE});`,
        'sfParallaxBaseCenter -= sfParallaxWindDrift;',
      );
    }
    wrapLines.push(
      'vec2 sfParallaxWrappedCenter = mod(',
      '  sfParallaxBaseCenter - uParallaxWorldFocus * uParallaxFactor + uParallaxTile * 0.5,',
      '  uParallaxTile',
      ') - uParallaxTile * 0.5;',
      // project_vertex always starts at the instance's original translation.
      // Keep one declaration across layers so the shared flight vertex shader
      // can also use the displacement after the wind-only branch closes.
      'vec2 sfParallaxDelta = sfParallaxWrappedCenter - instanceMatrix[3].xz;',
      'float sfParallaxEdge = max(abs(sfParallaxWrappedCenter.x), abs(sfParallaxWrappedCenter.y))',
      '  / (uParallaxTile * 0.5);',
      'transformed *= 1.0 - smoothstep(0.78, 0.97, sfParallaxEdge);',
    );
    shader.vertexShader = replaceRequiredShaderSource(
      shader.vertexShader,
      '#include <begin_vertex>',
      wrapLines.join('\n'),
      'wrapped instance center + edge shrink',
    );

    shader.vertexShader = replaceRequiredShaderSource(
      shader.vertexShader,
      '#include <project_vertex>',
      [
        '#include <project_vertex>',
        // Project the rotated, edge-scaled offset only. The wrapped center stays fixed.
        ...(wind ? [
          'vec2 sfGrainOffset = (mat3(instanceMatrix) * transformed).xz;',
          'sfParallaxDelta += uParallaxStreakDirection * (5.0 * uParallaxStreakAmount * dot(sfGrainOffset, uParallaxStreakDirection));',
        ] : []),
        'mvPosition.xyz += (modelViewMatrix * vec4(sfParallaxDelta.x, 0.0, sfParallaxDelta.y, 0.0)).xyz;',
        'gl_Position = projectionMatrix * mvPosition;',
      ].join('\n'),
      'projected instance wrap',
    );
  };

  const familyKey = canonicalizeSurfaceProgramFamilyKey([
    originalProgramCacheKey,
    INSTANCE_WRAP_SHADER_KEY,
    spin ? MID_SPIN_SHADER_KEY : '',
    wind ? DRIFT_WIND_SHADER_KEY : '',
  ].filter(Boolean).join('|'));
  material.customProgramCacheKey = () => familyKey;
  material.userData = {
    ...(material.userData || {}),
    spacefaceParallaxInstanceWrap: {
      version: 2,
      mode: 'per-instance-global-focus',
      tileFrozen: true,
      uniforms: motionUniforms,
    },
    ...(spin ? {
      spacefaceParallaxMidDebrisGpuSpin: {
        version: 2,
        axisAttribute: MID_SPIN_AXIS_ATTRIBUTE,
        paramsAttribute: MID_SPIN_PARAMS_ATTRIBUTE,
        uniforms: spinUniforms,
      },
    } : {}),
    ...(wind ? {
      spacefaceParallaxDriftWind: {
        version: 1,
        phaseAttribute: DRIFT_WIND_ATTRIBUTE,
        uniforms: windUniforms,
      },
    } : {}),
  };
  material.needsUpdate = true;
}

function replaceRequiredShaderSource(source, needle, replacement, label) {
  if (typeof source !== 'string' || !source.includes(needle)) {
    throw new Error(`[render] parallax band shader contract changed: missing ${label}`);
  }
  return source.replace(needle, replacement);
}

function readPalette(state) {
  return state && state.render ? state.render.sectorPalette : null;
}

function resolvePaletteColor(target, palette) {
  const value = palette && (palette.dust != null ? palette.dust : palette.nebulaTint);
  try { target.set(value != null ? value : FALLBACK_DUST); }
  catch (_) { target.set(FALLBACK_DUST); }
  return target;
}

function makeRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function disposeGroup(group, sharedMaps) {
  group.traverse((obj) => {
    if (obj.isInstancedMesh && obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (let i = 0; i < materials.length; i++) {
        const material = materials[i];
        if (!material) continue;
        const maps = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'];
        for (let m = 0; m < maps.length; m++) {
          const tex = material[maps[m]];
          if (!tex) continue;
          const shared = sharedMaps && (
            tex === sharedMaps.baseColor || tex === sharedMaps.normal || tex === sharedMaps.orm
          );
          if (!shared) tex.dispose();
        }
        material.dispose();
      }
    }
  });
}
