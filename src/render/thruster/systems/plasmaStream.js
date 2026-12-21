/**
 * Player thruster — swept ribbon sheets, a recorded world-space contrail, a drive forge, and a
 * nozzle throat. These are separate owners; see the VFX technique standard E5 (jet/history handoff).
 *
 *   ribbons  Short swept plasma sheets standing off each bell: the live instantaneous jet. Their
 *            spine is integrated from the bell's heading history (ribbon/exhaustLag.js), so a turn
 *            bends the jet — it flows back onto the bell instead of swinging rigidly with the hull.
 *   contrail Immutable history of positions the ship actually occupied: the long bright wake.
 *   forge    The collar at the mouth of the recorded line, with its own band flash.
 *   throat   Small billboarded discs at each bell for the searing over-range hot spot.
 *   path     Live-head sampler kept for diagnostics and the cold-drive sleep gate. Its legacy
 *            hidden "snake" strip mesh was dead weight (force-hidden, no consumers) and is deleted.
 *
 * Flow noise advects in world units at exhaust speed, so structure is born at the throat and
 * streams out of it. Nothing here is a texture sliding along a static mesh.
 */
import * as THREE from 'three';
import { LIVING_NOISE_GLSL } from '../../vfx/livingMaterial.glsl.js';
import { createPathSampler } from './pathSampler.js';
import { PlasmaRibbonPlume, STATION_COUNT } from '../ribbon/plasmaRibbons.js';
import { ContrailTrail, resolveContrailSpin } from '../ribbon/contrailTrail.js';
import { DriveForge } from '../ribbon/driveForge.js';
import { createExhaustLag } from '../ribbon/exhaustLag.js';
import {
  EMIT_FLOOR,
  createDriveEnvelope,
  integrateDriveEnvelope,
  plumeBornRamp,
  resolvePlumeShape,
} from '../ribbon/driveEnvelope.js';
import { createPlumeSlug, resetPlumeSlug, stepPlumeSlug } from '../ribbon/plumeSlug.js';
import { PLAYER_PLASMA_STREAM_RECIPE } from '../recipes/plasmaStreamRecipe.js';
import { resolveThrusterRecipes } from '../recipes/registry.js';
import { sustainedDriveLoad } from './throttleResponse.js';
import { resolveDyingDrive } from './dyingDrive.js';
import { entityPhaseOffset } from './continuousPlume.js';
import { resolveShipHullLengthWU, MAX_BOOST_TRAIL_HULL_MULT } from '../thrusterAllocator.js';

// Nozzle-interior glow: the hot throat INSIDE the bell (reference: engine cores are lit from
// within). One camera-facing disc per socket, depth-tested so the hull occludes it from the bow;
// additive, tight HDR core + bell-interior ring + soft halo. Not a trail billboard — the nozzle
// lamp. v29: the interior is machinery, not a decal — the bell wall catches drive light as a
// ring with gas spokes scrubbing it, the combustion face is mottled and slowly turns over, and
// the whole lamp runs hotter with the envelope. Structure earns the brightness the owner asked
// for; radius stays bound (an oversized disc reads as a white ball stuck on the hull).
const THROAT_VERT = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    // One instance per bell: the instance carries the bell position, the camera-facing turn and the
    // lamp radius, so every throat of the drive is one submission.
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;
const THROAT_FRAG = /* glsl */`
  ${LIVING_NOISE_GLSL}
  precision mediump float;
  varying vec2 vUv;
  uniform float uTime;
  uniform vec3 uColor;
  uniform vec3 uCoreColor;
  uniform float uDrive;
  uniform float uBoost;
  uniform float uOpacity;
  uniform float uRadiance;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    float ang = atan(p.y, p.x);
    // Searing core: white-hot gas at the throat, saturated through the tone mapper.
    float core = exp(-r * r * 7.5);
    // Bell-interior wall: an annulus at the lip that only truly lights once the drive is live,
    // broken into gas spokes scrubbing the wall. Two incommensurate spoke frequencies so it
    // never reads as a machined spline. At idle the wall stays dark metal (ring ~0.10).
    float ring = exp(-pow(abs(r - 0.66) * 4.2, 2.0))
      * (0.10 + uDrive * 0.30 + uBoost * 0.14)
      * (0.62 + 0.38 * (0.5 + 0.5 * sin(ang * 9.0 + uTime * 0.9))
        * (0.55 + 0.45 * (0.5 + 0.5 * sin(ang * 5.0 - uTime * 0.53))));
    float halo = exp(-r * 2.6) * 0.3;
    // Combustion face: slow mottle that turns over as the burn churns — interior detail, not a
    // strobe (micro-flicker below stays small on purpose).
    vec2 chamber=p*3.2+sfLivingCurl(p*1.7+vec2(uTime*.29,-uTime*.19))*.35;
    float combustion=sfLivingPotential(chamber-vec2(uTime*.47,0.0)).x;
    float mottle = .78 + .28 * combustion;
    float rim = 1.0 - smoothstep(0.72, 1.0, r);
    float fl = .92 + .08 * combustion; // local turnover, no 37/91-radian strobe
    // Lit from nothing: the lamp ramps in with the chamber heat instead of switching on at 30% of
    // its brightness (and, symmetrically, dims away instead of being switched off at 30%).
    float lit = smoothstep(0.0, 0.45, uDrive);
    float energy = (0.26 + uDrive * 0.62 + uBoost * 0.24) * lit;
    float i = (core * 0.85 + ring + halo) * mottle * energy * fl * rim;
    vec3 col = mix(uColor, uCoreColor, clamp(core * (1.0 + uDrive * 0.35), 0.0, 1.0));
    col *= min(i * uRadiance, 1.45);
    float alpha = clamp(i * uOpacity, 0.0, 1.0);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

const THROAT_COUNT = 4;

// A released bell keeps a little heat, then loses it. The ember is what a glide shows at the nozzle:
// it is lit only by a burn that really happened and cools on this clock however fast the ship is
// still moving, so a fast coast can never pass for thrust.
const COAST_EMBER = 0.22;
const COAST_EMBER_TAU_S = 0.7;

// Low sheds the outer picture first: the billow of the outer folds, the gas clumps, the glow of the
// recorded wake and the light on the hull. Throat, jet length and direction are untouched.
const LOW_SPREAD = 0.72;
const LOW_CLUMP = 0.4;
const LOW_WAKE_RADIANCE = 0.7;
const LOW_HULL_LIGHT = 0.6;

function createThroatMesh(T, color) {
  const geo = new T.PlaneGeometry(2, 2);
  const mat = new T.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new T.Color(color[0], color[1], color[2]) },
      uCoreColor: { value: new T.Color(1, 0.99, 0.97) },
      uDrive: { value: 0 },
      uBoost: { value: 0 },
      uOpacity: { value: 0.9 },
      uRadiance: { value: 2.4 },
    },
    vertexShader: THROAT_VERT,
    fragmentShader: THROAT_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: T.AdditiveBlending,
    // A camera-facing additive disc has no visible back face to draw: one submission, not the
    // two-pass transparent split.
    side: T.DoubleSide,
    forceSinglePass: true,
    toneMapped: false,
  });
  const mesh = new T.InstancedMesh(geo, mat, THROAT_COUNT);
  mesh.renderOrder = 11;
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.count = 0;
  return mesh;
}

export class PlasmaStreamSystem {
  constructor(THREE_NS, recipe = PLAYER_PLASMA_STREAM_RECIPE) {
    this.THREE = THREE_NS || THREE;
    this.recipe = recipe || PLAYER_PLASMA_STREAM_RECIPE;
    const pathCfg = this.recipe.path || {};

    this.pathCap = Math.max(16, pathCfg.capacity || 240);
    this.nSeg = this.pathCap;

    // The path sampler feeds the live-head diagnostic and the cold-drive sleep gate. The history
    // filament strip it once rendered was force-hidden dead weight and is deleted, not benched.
    this.sampler = createPathSampler(this.pathCap);

    this._cam = { x: 0, y: 8, z: 12 };
    this._camObj = null;
    this.group = null;
    // Every bell's throat lamp is one instance of one draw.
    this._throat = null;
    this._throatPose = new this.THREE.Object3D();
    this._time = 0;
    this._disposed = false;
    this._active = false;
    this._lastDrive = 0;
    this._lastBoost = 0;
    this._ignition = 0;
    this._pointCount = 0;
    this._pathErase = 0;
    this._hasNozzle = false;
    this._prevNx = 0;
    this._prevNy = 0;
    this._prevNz = 0;
    this._owner = null;
    // Stable default pose and owner token for socketless callers; never allocate this in update().
    this._fallbackNozzle = { x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 };

    // Two independent elements, because a jet and a flight history are not the same object.
    //
    //   _ribbons  the PLUME: nozzle-local, ~2 hull lengths, hot, gas flowing through it
    //   _trails   leftover thruster light: one ghost per bell, on the positions that bell occupied
    //
    // They were previously one thing, which forced the plume to be two seconds long — hundreds of
    // world units at cruise — so it read as a tail welded to the hull and dragged around.
    const rib = this.recipe.ribbon || {};
    this._filamentScale = rib.filamentScale ?? 1;
    this._ribbons = new PlasmaRibbonPlume(this.THREE, { ...rib, maxNozzles: THROAT_COUNT });
    this._fittedDrive = null;
    this._driveCore = new this.THREE.Color();
    this._driveEdge = new this.THREE.Color();
    this._trails = [];
    this._trailNozzles = [];
    // One forge mouth per line, each line's collar an instance of one forge draw. Paired with the
    // trail rather than with the bell, because it has to follow the line's heading, not the hull's.
    this._forge = null;

    // Rotational memory of the exhaust (owner ruling 2026-09-30: the jet flows back through a
    // turn instead of swinging rigidly with the hull). The recorder keeps the bell's heading
    // history; each frame while firing we integrate it into the world-space spine the ribbon
    // shader hangs its sheets on. Flight history stays the contrail's job — this remembers
    // DIRECTIONS only, and only while the drive is live.
    this._lag = createExhaustLag();
    this._centerCount = this._ribbons.stations || STATION_COUNT;
    this._centerData = new Float32Array(this._centerCount * 4);
    this._lagTipBend = 0;
    this._lagTipAgeS = 0;
    // Shock/clump structure object fed to the ribbon material (allocated once, filled from the
    // recipe below so look stays authored in one place).
    this._shock = { amplitude: 0, freqPerWU: 0, decayPerWU: 0, boostGain: 0 };
    // Sustained event-light source, refreshed every update (the hull light the bell casts).
    this._lightSource = { x: 0, y: 0, z: 0, drive: 0, boost: 0, on: false, ramp: 1 };

    const shockCfg = (this.recipe.jet || {}).shock || {};
    this._shock.amplitude = shockCfg.pinch != null ? shockCfg.pinch : 0;
    this._shockBaseAmp = this._shock.amplitude;
    this._shock.freqPerWU = shockCfg.pitchWU > 1e-3 ? Math.PI * 2 / shockCfg.pitchWU : 0;
    this._shock.decayPerWU = shockCfg.decayWU > 1e-3 ? 1 / shockCfg.decayWU : 0;
    this._shock.boostGain = shockCfg.boostGain != null ? shockCfg.boostGain : 0;
    this._clump = this.recipe.ribbon && this.recipe.ribbon.clump != null
      ? this.recipe.ribbon.clump : 0;

    for (let i = 0; i < THROAT_COUNT; i++) {
      this._trails.push(new ContrailTrail(this.THREE, { filamentScale: this._filamentScale }));
      this._trailNozzles.push({ x: 0, y: 0, z: 0, aftX: -1, aftY: 0, aftZ: 0 });
    }
    this._forge = new DriveForge(this.THREE, { count: this._trails.length });
    this._contrail = this._trails[0];
    this._env = createDriveEnvelope();
    // The visible gas of the live jet (head/tail), nozzle-local. See ribbon/plumeSlug.js: the
    // jet is a slug that is emitted at the throat and detaches on release, not a mesh scaled
    // toward the bell.
    this._slug = createPlumeSlug();
    // Chamber heat: lights with the spool, cools slower than the spool falls. Drives the throat
    // lamp and the hull light so neither is switched by a boolean.
    this._throatGlow = 0;
    this._ember = 0;
    // What the ribbon plume actually reads (the slug-adjusted shape); `_ribbonShape` stays the
    // envelope shape the recorded contrail, forge and jet/history handoff consume.
    this._plumeShape = { live: false, drive: 0, boost: 0, dash: 0, jetLength: 0, throatRadius: 0,
      spread: 0, radiance: 0, opacity: 0, centerData: null, centerCount: 0, shock: null, clump: 0 };
    this._ribbonShape = {};
    const jet = this.recipe.jet || {};
    this._ribbonBase = {
      jetLength: rib.jetLength != null ? rib.jetLength : (jet.lengthWU != null ? jet.lengthWU : 17),
      throatRadius: rib.throatRadius != null ? rib.throatRadius : 1.32,
      spread: rib.spread != null ? rib.spread : 2.6,
      radiance: rib.radiance != null ? rib.radiance : 1.12,
      opacity: rib.opacity != null ? rib.opacity : 0.10,
    };
  }

  setCamera(camera) {
    if (!camera || !camera.position) return;
    this._cam.x = camera.position.x;
    this._cam.y = camera.position.y;
    this._cam.z = camera.position.z;
    this._camObj = camera;
    if (this._ribbons) this._ribbons.setCamera(camera);
    this._setTrailCameras(camera);
  }

  setCameraPosition(x, y, z) {
    this._cam.x = x;
    this._cam.y = y;
    this._cam.z = z;
    this._camObj = null;
    if (this._ribbons) this._ribbons.material.uniforms.uCamPos.value.set(x, y, z);
    if (this._trails) {
      for (let i = 0; i < this._trails.length; i++) {
        this._trails[i].material.uniforms.uCamPos.value.set(x, y, z);
      }
    }
  }

  _setTrailCameras(camera) {
    if (!this._trails) return;
    for (let i = 0; i < this._trails.length; i++) this._trails[i].setCamera(camera);
  }

  _trailLiveCount() {
    let n = 0;
    if (!this._trails) return 0;
    for (let i = 0; i < this._trails.length; i++) {
      const live = this._trails[i].liveSampleCount();
      if (live > n) n = live;
    }
    return n;
  }

  attach(scene) {
    if (this._disposed || !scene || this.group) return this.group;
    const T = this.THREE;
    this.group = new T.Group();
    this.group.name = 'sf-liquid-plasma-root';

    // Contrails first, then the plume over them, then the throat quads. Traversals that take the last
    // matching mesh therefore keep landing where they used to.
    for (let i = 0; i < this._trails.length; i++) this._trails[i].attach(this.group);
    this._forge.attach(this.group);
    this._ribbons.attach(this.group);
    if (this._camObj) {
      this._setTrailCameras(this._camObj);
      this._ribbons.setCamera(this._camObj);
    }

    // Nozzle throat glows next so group traversals that take the last strip mesh (unit tests,
    // look-dev gates) keep measuring the wake strips, not these quads.
    const throatCfg = this.recipe.throat || {};
    const throatColor = throatCfg.color || [0.5, 0.9, 1];
    this._throat = createThroatMesh(T, throatColor);
    this._throat.name = 'sf-plasma-throat';
    this.group.add(this._throat);
    this.group.traverse(node => { if (node.isMesh) node.__sfDriveGroup = this.group; });

    scene.add(this.group);
    return this.group;
  }

  reset() {
    this.sampler.clear();
    this._active = false;
    this._pointCount = 0;
    this._pathErase = 0;
    this._ignition = 0;
    this._hasNozzle = false;
    this._lag.reset();
    this._lightSource.on = false;
    if (this._throat) { this._throat.visible = false; this._throat.count = 0; }
    if (this._ribbons) this._ribbons.reset();
    if (this._trails) {
      for (let i = 0; i < this._trails.length; i++) this._trails[i].reset();
    }
    if (this._env) {
      this._env.spool = 0; this._env.spoolVel = 0; this._env.boost = 0; this._env.dash = 0;
      this._env.dashAge = -1; this._env.target = 0;
    }
    if (this._slug) resetPlumeSlug(this._slug);
    this._throatGlow = 0;
    this._ember = 0;
    if (this.group) this.group.visible = false;
  }

  /** Publish detached ribbon/contrail resources as well as the live throat and center field. */
  contextLossResources() {
    const resources = [];
    const seen = new Set();
    const add = (resource) => {
      if (!resource || typeof resource !== 'object' || seen.has(resource)) return;
      seen.add(resource);
      resources.push(resource);
    };
    const addProvider = (provider) => {
      if (!provider || typeof provider.contextLossResources !== 'function') return;
      const owned = provider.contextLossResources();
      if (Array.isArray(owned)) for (const resource of owned) add(resource);
    };
    add(this.group);
    addProvider(this._ribbons);
    for (const trail of this._trails || []) addProvider(trail);
    addProvider(this._forge);
    if (this._throat) {
      add(this._throat);
      add(this._throat.geometry);
      add(this._throat.material);
      add(this._throat.instanceMatrix);
    }
    return resources;
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.reset();
    if (this._ribbons) { this._ribbons.dispose(); this._ribbons = null; }
    if (this._trails) {
      for (let i = 0; i < this._trails.length; i++) this._trails[i].dispose();
      this._trails.length = 0;
    }
    if (this._forge) this._forge.dispose();
    this._contrail = null;
    this._forge = null;
    this._lag = null;
    this._centerData = null;
    if (this.group && this.group.parent) this.group.parent.remove(this.group);
    if (this._throat) {
      this._throat.geometry.dispose();
      this._throat.material.dispose();
      this._throat.dispose();
      this._throat = null;
    }
    this.group = null;
  }

  update(dt, sockets, driveInfo, a11y = null, owner = null, simTime = 0, profileId = null, driveSubsystem = null) {
    if (this._disposed || !this.group) return { live: 0, pathPoints: 0, continuous: true };
    // All bells, throat lamps and contrails share this draw owner, including
    // their cooling frames after the throttle is released.
    this.group.__sfDriveOwner = owner;
    const drive = Math.max(0, driveInfo && driveInfo.drive || 0);
    const throttle = Math.max(0, driveInfo && driveInfo.throttle || 0);
    const boost = Math.max(0, driveInfo && driveInfo.boost || 0);
    // Already fully cold and nothing commanded: skip envelope integrate + repeated reset().
    // The cold gate below still runs reset() once when first going dark; subsequent quiet
    // ticks were re-zeroing throats/trails/env every frame with no picture effect.
    const commanded = Math.max(throttle, drive, boost) > 0.001;
    const speed = Math.max(0, driveInfo && driveInfo.speed || 0);
    const drifting = !commanded && speed > 1 && !!sockets?.length && !owner?.flags?.docked;
    if (!commanded && !drifting && !this._active && !this.sampler.hasLive && !this.group.visible) {
      return { live: 0, pathPoints: 0, continuous: true };
    }
    const frameDt = Number.isFinite(dt) ? Math.max(0, Math.min(0.1, dt)) : 0;
    // A coast keeps heat in the bell without treating velocity as thrust.
    // Retros and a parked hull still cut the main drive.
    const coasting = !commanded && speed > 4 && !driveInfo?.retroOnly && !(driveInfo?.reverse > 0.05);
    // Everything the plume shows is driven off the smoothed envelope, including the throat glow. The
    // previous raw `Math.max` of live inputs is what made pressing forward a one-frame jump from
    // idle to full — the "clips from small to big instantly" this construction exists to fix.
    integrateDriveEnvelope(this._env, {
      throttle: Math.max(throttle, drive),
      speedNorm: Math.max(0, Math.min(1, driveInfo && driveInfo.speedDrive || 0)),
      boosting: boost > 0.5,
      dashFired: !!(driveInfo && driveInfo.dashFired),
      coasting,
      alive: true,
    }, frameDt);
    const activeDrive = this._env.spool;
    // Chamber heat: follows the spool up, cools on its own (slower) clock. The throat lamp and the
    // hull light read THIS, so neither is a boolean that flips at a third of its brightness.
    // In a glide it cools toward the ember of the last burn, which is itself going out.
    if (commanded || coasting) {
      this._ember = Math.max(Math.min(COAST_EMBER, activeDrive),
        this._ember * Math.exp(-frameDt / COAST_EMBER_TAU_S));
    } else this._ember = 0;
    const idleGlow = coasting ? this._ember : 0;
    this._throatGlow = Math.max(activeDrive,
      idleGlow + (this._throatGlow - idleGlow) * Math.exp(-frameDt / 0.12));
    if (this._throatGlow < 0.004) this._throatGlow = 0;
    this._time += frameDt;
    this._lastDrive = activeDrive;

    // Use the drive envelope directly. Filtering it again kept the drawn
    // core in boost long after the pilot released it.
    const prevBoost = this._lastBoost;
    const boostSm = this._env.boost;
    this._lastBoost = boostSm;

    const jetCfg = this.recipe.jet || {};
    const ignCfg = jetCfg.ignition || {};
    // One-shot ignition transient: boost light-up is an EVENT (overpressure flare, shock train
    // snapping in) that then settles, not a linear ramp of the same shape.
    if (boostSm - prevBoost > 0.06) {
      this._ignition = Math.min(1, this._ignition + (boostSm - prevBoost) * 4.5);
    }
    this._ignition = Math.max(0, this._ignition
      - frameDt * (ignCfg.decayPerS != null ? ignCfg.decayPerS : 3.6));
    const ignition = this._ignition;
    if (profileId) {
      // Only a changed fitting needs a recipe walk. The live stream, rim
      // and throat share the same heat envelope and existing materials.
      const jet = this._ribbons.material.uniforms;
      const rim = this._forge.material.uniforms;
      const throat = this._throat.material.uniforms;
      if (this._fittedDrive !== profileId) {
        this._fittedDrive = profileId;
        for (const layer of resolveThrusterRecipes(profileId).main.layers) {
          if (layer.role === 'core') this._driveCore.set(layer.colorHex);
          if (layer.role === 'inner') jet.uMidColor.value.set(layer.colorHex);
          if (layer.role === 'sheath') this._driveEdge.set(layer.colorHex);
        }
        rim.uEdgeColor.value.copy(jet.uMidColor.value);
        throat.uColor.value.copy(jet.uMidColor.value);
        for (const trail of this._trails) {
          const ink = trail.material.uniforms;
          ink.uMidColor.value.copy(jet.uMidColor.value);
          ink.uEdgeColor.value.copy(jet.uMidColor.value).lerp(this._driveEdge, 0.55);
        }
      }
      const load = sustainedDriveLoad(activeDrive, boostSm, ignition);
      // Preserve the hot throat under load. The fitted drive tints the
      // fringe much more strongly than the white centre of the burn.
      jet.uCoreColor.value.setRGB(1, 0.99, 0.97).lerp(this._driveCore, load * 0.25);
      jet.uEdgeColor.value.copy(jet.uMidColor.value).multiplyScalar(0.4).lerp(this._driveEdge, load);
      rim.uCoreColor.value.copy(jet.uCoreColor.value);
      throat.uCoreColor.value.copy(jet.uCoreColor.value);
    }

    // One authority for "is the drive actually firing". The recipe used to carry its own idleFloor of
    // 0.04, below the envelope's idle glow of 0.06, so a parked ship read as emitting forever.
    const emitting = activeDrive >= EMIT_FLOOR && this._env.target > EMIT_FLOOR;
    // The lamp is live while firing, or while the chamber is still cooling from a hotter state
    // than the spool (below 0.03 the lamp's shader energy is under 1% - nothing to see). A merely
    // idling spool (a tiny constant command) is not a lamp.
    const throatLive = this._throatGlow > 0.03
      && (activeDrive >= EMIT_FLOOR || this._throatGlow > activeDrive + 1e-6);

    const list = sockets && sockets.length ? sockets : null;
    // Every element uses the same fitted poses. Production ax points into
    // the hull, so the flow leaves along -ax. Only a socketless hull falls back.
    const primary = list ? list[0] : this._fallbackNozzle;
    const nSock = list ? Math.min(list.length, this._trailNozzles.length) : 1;
    for (let i = 0; i < nSock; i++) {
      const socket = list ? list[i] : primary;
      const bell = this._trailNozzles[i];
      const ax = Number.isFinite(socket.ax) ? socket.ax : 1;
      const ay = Number.isFinite(socket.ay) ? socket.ay : 0;
      const az = Number.isFinite(socket.az) ? socket.az : 0;
      const len = Math.hypot(ax, ay, az);
      bell.x = socket.x || 0;
      bell.y = socket.y || 0;
      bell.z = socket.z || 0;
      bell.aftX = len ? -ax / len : -1;
      bell.aftY = len ? -ay / len : 0;
      bell.aftZ = len ? -az / len : 0;
    }
    const nozzle = this._trailNozzles[0];
    const { x: nx, y: ny, z: nz, aftX: ex, aftY: ey, aftZ: ez } = nozzle;

    const pathCfg = this.recipe.path || {};
    const spacing = pathCfg.sampleSpacingWU || 0.5;
    const disc = Math.min(
      pathCfg.discontinuityMaxWU || 640,
      Math.max(pathCfg.discontinuityFloorWU || 160, speed * 0.08 + 80),
    );

    // Owner change or a teleport-scale jump invalidates the pose we are extrapolating from — and
    // the heading memory with it: a new hull's jet must not bend around the old hull's turns.
    const ownerId = owner != null ? owner : primary;
    const jumped = this._hasNozzle
      && Math.hypot(nx - this._prevNx, nz - this._prevNz) > disc;
    if (this._owner !== ownerId || jumped) {
      // A different hull, or the same one somewhere else: close the open wake segment so the next
      // sample starts a new one. Recorded samples stay where they were laid and keep their age.
      if (jumped || (owner != null && this._hasNozzle)) {
        for (let i = 0; i < this._trails.length; i++) this._trails[i].update(0, null, null);
      }
      this._owner = ownerId;
      this._hasNozzle = false;
      this._lag.reset();
    }

    // Nothing commanded, nothing left over: go fully cold. This tests the raw COMMAND, not the smoothed
    // envelope, because `reset()` zeroes the envelope — gating on the envelope meant a drive spooling up
    // from cold got reset every frame before it could cross the firing threshold, and never lit at all.
    if (!commanded && !drifting && !emitting && !this.sampler.hasLive && this._trailLiveCount() < 2
      && !this._slug.live && !throatLive) {
      this.reset();
      return { live: 0, pathPoints: 0, continuous: true };
    }

    const period = 1 / Math.max(12, pathCfg.sampleHz || 40);
    if (emitting) {
      this.sampler.follow(
        nx, nz, Math.atan2(-ez, -ex), dt, ownerId, spacing, disc, period,
      );
      // Heading memory records ONLY while the drive is live: gas exists downstream of the bell
      // only while there is gas coming out of it. A released brake stops extending the memory;
      // what was recorded ages out on its own timestamps.
      this._lag.record(this._time, Math.atan2(ez, ex));
    }
    const driveCfg = this.recipe.drive || {};
    const flashScale = a11y && a11y.reducedFlash ? 0.72 : 1;
    const low = !!(a11y && (a11y.lowQuality || a11y.qualityTier === 'low'));
    const motionScroll = a11y && a11y.reducedMotion ? 0.12 : 1;
    const hullFrac = owner?.hullMax > 0 && Number.isFinite(owner.hull) ? owner.hull / owner.hullMax : 1;
    const dying = resolveDyingDrive(hullFrac, simTime, entityPhaseOffset(owner?.id), a11y, driveSubsystem);

    // Boost is LENGTH and HEAT, not width. Width barely moves, so a boost reads as the plume
    // spearing out and going white rather than the whole cone inflating in place.
    const boostLength = driveCfg.boostLengthMul ?? 1.85;
    const boostLenMul = 1 + (boostLength - 1) * boostSm;

    const lengthFloor = jetCfg.driveLengthFloor != null ? jetCfg.driveLengthFloor : 0.45;
    const baseLen = jetCfg.lengthWU != null ? jetCfg.lengthWU : 14;
    const driveLen = lengthFloor + (1 - lengthFloor) * Math.min(1.15, activeDrive);
    // The reach the CURRENT drive supports. It goes to exactly zero at the dark threshold (the
    // `born` ramp) instead of being floored at 1.5 WU, so there is no stub to snap out of existence;
    // the plume slug (below) decides how much of that reach is actually drawn and where it starts.
    const paceStretch = Number.isFinite(driveInfo && driveInfo.paceStretch)
      ? Math.max(1, Math.min(1.3, driveInfo.paceStretch))
      : 1;
    // CX-086: cap the live boost plume at <= 1.5x hull length so the player ship
    // stays the clearest thing on screen. Only enforce when the owner carries a hull radius
    // (live ships) or is actively boosting.
    const hasHullRadius = !!(owner && Number.isFinite(owner.radius) && owner.radius > 0);
    // God-rank trail (fh2-feel-swarm-curve-25): the player stream scales the CX-086 cap
    // x1 -> x2.5 with total held ranks (driveInfo.trailScale, 1 everywhere else).
    const trailScale = Number.isFinite(driveInfo && driveInfo.trailScale)
      ? Math.max(1, Math.min(2.5, driveInfo.trailScale))
      : 1;
    const hullLength = (hasHullRadius || boostSm > 0.01)
      ? resolveShipHullLengthWU(owner)
      : 0;
    const maxTrailCapWU = hullLength * MAX_BOOST_TRAIL_HULL_MULT * trailScale;
    let reachTarget = baseLen * driveLen * boostLenMul * plumeBornRamp(activeDrive)
      * paceStretch
      * (1 + ignition * (ignCfg.lengthOvershoot != null ? ignCfg.lengthOvershoot : 0.24));
    if (maxTrailCapWU > 0 && reachTarget > maxTrailCapWU) {
      reachTarget = maxTrailCapWU;
    }

    // Path-thread release: while thrusting the live head is pinned at the nozzle; after cutoff the
    // spent sampler thread is drained and released, which is also what lets the system sleep.
    const releaseCfg = this.recipe.thread || this.recipe.snake || {};
    const eraseS = releaseCfg.eraseS != null ? releaseCfg.eraseS : 1.5;
    if (emitting) {
      this._pathErase = 0;
    } else {
      this._pathErase += frameDt / Math.max(0.05, eraseS);
      if (this._pathErase >= 1.15) this.sampler.clear();
    }

    this._prevNx = nx;
    this._prevNy = ny;
    this._prevNz = nz;
    this._hasNozzle = true;

    this.group.visible = true;

    // ---- Element builds ----------------------------------------------------------------------
    // The exhaust is swept ribbon sheets. Two earlier constructions were rejected here — camera-facing
    // sheets, which cannot self-occlude, and an isotropic raymarched volume, which can only ever
    // produce soft shoulders and so always read as smoke (VFX standard, bans B3 and B12).
    resolvePlumeShape(this._env, this._ribbonBase, this._ribbonShape);
    this._ribbonShape.emitting = emitting;
    this._ribbonShape.drifting = drifting;
    this._ribbonShape.stopped = !commanded && !drifting;
    // Reduced flash damps the hot-fold radiance of the ribbon sheets (and the recorded wake that
    // consumes the same shape). Silhouette, length, flow and opacity are untouched: the standard
    // forbids using alpha as a throttle channel.
    this._ribbonShape.radiance *= flashScale;
    if (low) this._ribbonShape.spread *= LOW_SPREAD;

    // THE SLUG. The throat lamp and the recorded contrail still follow the spool, but what the live
    // jet DRAWS is a slug of gas with a head and a tail (ribbon/plumeSlug.js): it runs out of the
    // throat on press and detaches from it on release, cooling as it goes. Radiance is limited
    // before the flares (dash/boost) are applied so the ignition flare itself is not damped.
    const rShape = this._ribbonShape;
    const flareMul = 1 + this._env.boost * 0.45 + this._env.dash * 1.6;
    const slug = this._slug;
    stepPlumeSlug(
      slug, activeDrive, this._env.target || 0, reachTarget,
      rShape.radiance / (flareMul > 1e-6 ? flareMul : 1),
      this._ribbonBase.radiance * flashScale, frameDt,
    );
    const jetLen = slug.length;
    const pShape = this._plumeShape;
    pShape.live = slug.live;
    pShape.drive = rShape.drive;
    pShape.boost = rShape.boost;
    pShape.dash = rShape.dash;
    pShape.jetLength = Math.max(jetLen, 1e-3);
    pShape.throatRadius = rShape.throatRadius * this._filamentScale * 1.18;
    pShape.spread = rShape.spread * this._filamentScale * 1.26;
    pShape.radiance = slug.radiance * flareMul * dying.dim;
    pShape.opacity = rShape.opacity;
    // The shock-cell diamonds are standing waves AT THE LIP; a detached slug has left the lip.
    this._shock.amplitude = this._shockBaseAmp
      * (1 - Math.max(0, Math.min(1, slug.rootOffset / 3)));
    // The recorded burn shares the live engine's fury at the moment it is written: boost and the
    // ignition flare sear a hotter hole, which then cools on its own age clock like any sample.
    this._ribbonShape.trailRadiance = 2.1 * (1 + boostSm * 0.35 + ignition * 0.5) * flashScale * dying.dim
      * (low ? LOW_WAKE_RADIANCE : 1);
    this._ribbonShape.trailOpacity = 0.10;

    // Tumble corkscrew only. Passing raw angVel here made every arrow-key turn shove the
    // exhaust 6 WU off the bell, always to screen-right from a +X rest heading.
    this._ribbonShape.spin = resolveContrailSpin(owner);
    // The jet's own flow clock, published on the shared shape. `resolveJetHandoff` needs it to
    // report where the travelling wave has got to at the boundary; without it the handoff's
    // flow phase is a constant and the history has nothing to line its structure up with.
    this._ribbonShape.time = this._time;
    this._ribbonShape.recipe = this.recipe;
    // The hot jet stays short. Allow the cooler flight record about four hull
    // lengths at cruise and six in boost, still limited by its one-second life.
    // At full Swarm rank keep the extra reach to one hull, even in boost.
    // The jet retains its rank scaling without multiplying the whole wake.
    const rankReach = (trailScale - 1) / 1.5;
    this._ribbonShape.maxVisibleSpanWU = hullLength * (3.9 + 2.1 * boostSm + rankReach);

    let trailLive = 0;
    for (let ti = 0; ti < this._trails.length; ti++) {
      const trail = this._trails[ti];
      const forge = this._forge;
      if (ti >= nSock) {
        trail.update(frameDt, null, this._ribbonShape);
        forge.update(null, null, this._ribbonShape, ti);
        continue;
      }
      const nz = this._trailNozzles[ti];
      trail.setCamera(this._camObj);
      trail.update(frameDt, nz, this._ribbonShape);
      const live = trail.liveSampleCount();
      if (live > trailLive) trailLive = live;

      // The mouth rides the line's own heading and fires on the line's own pulse, so the flash at
      // the bell and the band leaving it are one event rather than two effects near each other.
      // The forge takes its aim from the nozzle axis; the legacy `aft` fallback is never needed
      // here, so no dead aim vector is maintained.
      forge.setCamera(this._camObj);
      forge.update(nz, null, this._ribbonShape, ti);
    }
    const lagCfg = jetCfg.lag || {};
    const refSpeed = lagCfg.exhaustRefSpeedWU || 20;
    const tipAge = Math.max(
      lagCfg.minTipAgeS != null ? lagCfg.minTipAgeS : 0.12,
      Math.min(lagCfg.maxMemoryS != null ? lagCfg.maxMemoryS : 0.85, slug.head / refSpeed),
    );
    this._lagTipAgeS = tipAge;
    // Share one fixed-size station array across the fitted bells. At rest
    // there is no flown tangent, so use the nozzle's own heading history.
    const perBell = trailLive >= 2;
    pShape.perBellSpine = perBell;
    pShape.centerCount = perBell ? Math.floor(this._centerCount / nSock) : this._centerCount;
    if (perBell) {
      this._lagTipBend = 0;
      if (slug.live) {
        for (let i = 0; i < nSock; i++) {
          this._trails[i].writeSpine(this._centerData, i * pShape.centerCount, pShape.centerCount,
            this._trailNozzles[i], slug.rootOffset, jetLen);
        }
      }
    } else {
      this._lagTipBend = this._lag.buildCenterline({
        out: this._centerData,
        count: this._centerCount,
        x: nx, y: ny, z: nz,
        aftY: ey,
        heading: Math.atan2(ez, ex),
        nowS: this._time,
        tipAgeS: tipAge,
        jetLength: jetLen,
        rootOffset: slug.rootOffset,
        maxBendRad: lagCfg.maxBendRad != null ? lagCfg.maxBendRad : 1.4,
      });
    }
    this._ribbonShape.shock = this._shock;
    const clump = low ? this._clump * LOW_CLUMP : this._clump;
    this._ribbonShape.clump = clump;
    pShape.centerData = this._centerData;
    pShape.shock = this._shock;
    pShape.clump = clump;

    // The jet, standing off the bell. Short by construction. Reduced motion slows the sheet's own
    // flow clock (the same 0.12 rate the retro jets use); throttle response and length stay live.
    this._ribbons.setCamera(this._camObj);
    this._ribbons.update(frameDt * motionScroll, nozzle, pShape, this._trailNozzles, nSock);

    this._active = emitting || drifting || trailLive >= 2 || slug.live || throatLive;

    // Sustained event-light source: the lit bell itself, refreshed every live frame so vfx can
    // keep the player's hull light on the exact nozzle the jet is leaving. (The family-plume
    // light path never fires for the plasma stream — its fleet record's driveState stays zero.)
    const ls = this._lightSource;
    ls.on = throatLive;
    // Ramp: the hull light fades in/out with the chamber heat (vfx scales its intensity by this),
    // instead of snapping on/off at about a quarter of its brightness.
    ls.ramp = Math.max(0, Math.min(1, this._throatGlow / 0.35));
    ls.ramp = ls.ramp * ls.ramp * (3 - 2 * ls.ramp) * dying.dim * (low ? LOW_HULL_LIGHT : 1);
    ls.x = nx;
    ls.y = ny;
    ls.z = nz;
    ls.drive = Math.max(activeDrive, this._throatGlow);
    ls.boost = boostSm;

    // Nozzle throat glows — one per live socket, camera-billboarded, depth-tested against hull.
    const throatCfg = this.recipe.throat || {};
    // A real throat does not grow when you open the taps — it gets hotter. Radius barely moves.
    const throatRadius = (throatCfg.radiusWU != null ? throatCfg.radiusWU : 1.45)
      * (0.82 + activeDrive * 0.14 + boostSm * 0.08 + ignition * 0.12);
    const throatOpacity = (throatCfg.opacity != null ? throatCfg.opacity : 0.9) * flashScale;
    const throatRadiance = (throatCfg.radiance != null ? throatCfg.radiance : 2.4)
      * (1 + boostSm * 0.35 + ignition * 0.55) * flashScale * dying.dim;
    const throat = this._throat;
    const throatCount = throatLive && list ? Math.min(nSock, THROAT_COUNT) : 0;
    const tPose = this._throatPose;
    if (throatCount > 0) {
      // The draw sits at the first bell so the transparent sort sees the lamp where it is; each
      // instance is its bell relative to that.
      const s0 = list[0];
      const ox = s0.x || 0, oy = s0.y || 0, oz = s0.z || 0;
      throat.position.set(ox, oy, oz);
      if (this._camObj && this._camObj.quaternion) tPose.quaternion.copy(this._camObj.quaternion);
      else tPose.quaternion.identity();
      tPose.scale.setScalar(throatRadius);
      for (let ti = 0; ti < throatCount; ti++) {
        const sock = list[ti];
        tPose.position.set((sock.x || 0) - ox, (sock.y || 0) - oy, (sock.z || 0) - oz);
        tPose.updateMatrix();
        throat.setMatrixAt(ti, tPose.matrix);
      }
      throat.instanceMatrix.needsUpdate = true;
    }
    throat.count = throatCount;
    throat.visible = throatCount > 0;
    if (throatCount > 0) {
      const tu = throat.material.uniforms;
      tu.uTime.value = this._time;
      tu.uDrive.value = this._throatGlow;
      tu.uBoost.value = boostSm;
      tu.uOpacity.value = throatOpacity;
      tu.uRadiance.value = throatRadiance;
    }

    const ribbonInfo = this._ribbons.inspect();
    this._pointCount = trailLive;
    return {
      live: this._pointCount,
      continuous: true,
      medium: 'ribbon-sheets',
      pointCount: this._pointCount,
      construction: 'swept-ribbon-sheets',
      jetLengthWU: jetLen,
      ribbons: ribbonInfo.ribbons,
      ribbonStations: ribbonInfo.stations,
      plumeSeconds: ribbonInfo.plumeSeconds,
      spool: this._env.spool,
      dash: this._env.dash,
      ignition,
    };
  }

  /**
   * True while the live jet or the throat lamp is still dying out after the command has gone.
   * The renderer's idle-sleep gate asks this so it does not `reset()` the stream (a hard hide) in
   * the middle of a release taper just because the commanded drive has already reached zero.
   * Keep ticking the recorded wake through its last visible sample as well.
   */
  isFading() {
    return !this._disposed && !!this.group
      && !((this._env.target || 0) > EMIT_FLOOR)
      && (this._slug.live || this._pointCount >= 2
        || (this._throatGlow > 0.03 && this._throatGlow > this._env.spool + 1e-6));
  }

  /** True while this stream is drawing gas at the bells (attached, or a slug still leaving). */
  isDrawingJet() {
    return !this._disposed && !!this.group && this.group.visible && this._slug.live;
  }

  /**
   * The sustained hull-light source this system owes the bell while the drive is live, or null
   * when cold. One shared scratch record — copy out before the next update.
   */
  eventLightSource() {
    if (this._disposed || !this._lightSource.on) return null;
    return this._lightSource;
  }

  /**
   * Floating-origin rebase. The world shifts under the ship every 8192 WU; the live jet is
   * nozzle-local and follows for free, but anything holding absolute positions has to be told.
   * This system owns the call site for the wake it drives, so it owns the forwarding.
   *
   * Guarded on the callee side: the recorded-history owner supplies `reproject`, and a build
   * without it falls back to clearing the diagnostic sampler rather than silently keeping stale
   * world coordinates.
   *
   * @param {number} dx world-space shift applied to every retained position
   * @param {number} dz
   */
  reproject(dx, dz) {
    const x = Number.isFinite(dx) ? dx : 0;
    const z = Number.isFinite(dz) ? dz : 0;
    if (x === 0 && z === 0) return;
    if (this._trails) {
      for (let i = 0; i < this._trails.length; i++) {
        const trail = this._trails[i];
        if (trail && typeof trail.reproject === 'function') trail.reproject(x, z);
        else if (trail && typeof trail.reset === 'function') trail.reset();
      }
    }
    if (this.sampler) {
      if (typeof this.sampler.reproject === 'function') this.sampler.reproject(x, z);
      else if (typeof this.sampler.clear === 'function') this.sampler.clear();
    }
    if (this._hasNozzle) {
      this._prevNx += x;
      this._prevNz += z;
    }
  }

  _flownTipBend() {
    const p = this._centerData;
    const k = (this._plumeShape.centerCount - 1) * 4;
    const ax = p[4] - p[0], az = p[6] - p[2];
    const bx = p[k] - p[k - 4], bz = p[k + 2] - p[k - 2];
    return Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz));
  }

  inspect() {
    return {
      live: this._active ? this._pointCount : 0,
      continuous: true,
      medium: 'ribbon-sheets',
      capacity: this.nSeg,
      active: this._active,
      path: this.sampler.inspect(),
      recipeId: this.recipe && this.recipe.id,
      drive: this._lastDrive,
      boost: this._lastBoost,
      ignition: this._ignition,
      pointCount: this._pointCount,
      ribbon: this._ribbons ? this._ribbons.inspect() : null,
      contrail: this._contrail ? this._contrail.inspect() : null,
      forge: this._forge ? this._forge.inspect() : null,
      envelope: { spool: this._env.spool, boost: this._env.boost, dash: this._env.dash },
      lag: {
        stations: this._centerCount,
        tipAgeS: this._lagTipAgeS,
        tipBendRad: this._plumeShape.perBellSpine && this._slug.live
          ? this._flownTipBend() : this._lagTipBend,
        history: this._lag ? this._lag.inspect() : null,
      },
      construction: 'swept-ribbon-sheets',
    };
  }
}

export default PlasmaStreamSystem;
