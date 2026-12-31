/**
 * Player thruster — swept ribbon sheets, a recorded world-space contrail, a drive forge, and a
 * nozzle throat. These are separate owners; see the VFX technique standard E5 (jet/history handoff).
 *
 *   ribbons  Short swept plasma sheets standing off each bell: the live instantaneous jet. Their
 *            spine is integrated from the bell's heading history (ribbon/exhaustLag.js), so a turn
 *            bends the jet — it flows back onto the bell instead of swinging rigidly with the hull.
 *   contrail Immutable history of positions the ship actually occupied: the long bright wake.
 *   forge    The steady collar aligned to the current nozzle axis.
 *   throat   Fitted annular discharge channels with a recessed hub and a hot cathode.
 *   path     Live-head sampler kept for diagnostics and the cold-drive sleep gate. Its legacy
 *            hidden "snake" strip mesh was dead weight (force-hidden, no consumers) and is deleted.
 *
 * Flow noise advects in world units at exhaust speed, so structure is born at the throat and
 * streams out of it. Nothing here is a texture sliding along a static mesh.
 */
import * as THREE from 'three';
import { MODULE_BY_ID } from '../../../data/modules.js';
import { getEngineProfileBase } from '../../vfxProfiles.js';
import { createPathSampler } from './pathSampler.js';
import { PlasmaRibbonPlume, STATION_COUNT } from '../ribbon/plasmaRibbons.js';
import { ContrailTrail, resolveContrailSpin } from '../ribbon/contrailTrail.js';
import { DriveForge, NozzlePose, writeNozzlePose } from '../ribbon/driveForge.js';
import { createExhaustLag } from '../ribbon/exhaustLag.js';
import {
  BOOST_GROW_S,
  EMIT_FLOOR,
  createDriveEnvelope,
  integrateDriveEnvelope,
  plumeBornRamp,
  resolvePlumeShape,
  resolveJetHandoff,
} from '../ribbon/driveEnvelope.js';
import { createPlumeSlug, resetPlumeSlug, stepPlumeSlug } from '../ribbon/plumeSlug.js';
import { BOOST_EXHAUST, FITTED_BURN, PLAYER_PLASMA_STREAM_RECIPE, smoothstep } from '../recipes/plasmaStreamRecipe.js';
import { resolveThrusterRecipes } from '../recipes/registry.js';
import { sustainedDriveLoad } from './throttleResponse.js';
import { resolveDyingDrive } from './dyingDrive.js';
import { entityPhaseOffset } from './continuousPlume.js';
import { resolveShipHullLengthWU, MAX_BOOST_TRAIL_HULL_MULT } from '../thrusterAllocator.js';
import { bodyDamageTier } from '../../vfx/bodyHitRead.js';

// Number of stator shoes, half-width of the insulator between them, width
// of the discharge bed and clocking of the first shoe in turns of a pitch.
// Keep the fitted engine's colour. A replacement motor still seats in the
// tug's cast cross, the Shiv's three slim blades or the Mule's heavy cage.
const STATOR = {
  ship_kestrel:   [4, .076, 1.00, .50],
  ship_wasp:      [3, .052,  .78, .25],
  ship_mule:      [6, .123, 1.18, .00],
  ship_pelican:   [5, .086,  .90, .50],
  ship_hornet:    [7, .061,  .85, .12],
  ship_drifter:   [4, .122,  .82, .00],
  ship_hawser:    [5, .112, 1.13, .25],
  ship_ironback:  [8, .145, 1.14, .50],
  ship_atlas:     [4, .072, 1.21, .00],
  ship_ranger:    [3, .088,  .91, .50],
  ship_bastion:   [6, .069, 1.05, .50],
  ship_warden:    [5, .089, 1.05, .16],
  ship_colossus:  [8, .104,  .87, .00],
  ship_leviathan: [3, .147, 1.20, .00],
};

function seatDischarge(uniforms, owner, drive) {
  uniforms.uStator.value.fromArray(STATOR[owner?.data?.defId] ?? STATOR.ship_kestrel);
  uniforms.uBellLoss.value.set(bodyDamageTier(owner?.hull, owner?.hullMax) / 3,
    drive?.destroyed ? 1 : drive?.effectiveDisabled ? 0.76 : 0);
}

// The cathode, hub, channel and outer wall are one surface of revolution. The
// white line is a raised discharge channel: it foreshortens with the actual bell
// and leaves a bright crescent visible even when the pilot looks straight down.
const THROAT_VERT = /* glsl */`
  varying vec2 vUv;
  varying vec3 vBank;
  uniform float uDrive;
  uniform float uBoost;
  uniform float uRadiance;
  void main() {
    vUv = uv;
    // A pressure sleeve moves within the bolted outer ring. The gas
    // opens the iris and drives it aft. Neither the hub nor the flange
    // moves, so the plume always exits the very same measured socket.
    float sleeve = smoothstep(0.25, 0.625, uv.y) * (1.0 - smoothstep(0.75, 1.0, uv.y));
    float pressure = clamp(0.78 * uDrive + 0.22 * uBoost, 0.0, 1.0);
    vec3 seat = position;
    seat.xy *= 1.0 + sleeve * (pressure * 0.15 - 0.10);
    seat.z += sleeve * (0.16 + pressure * 0.26);
    mat4 bell = modelViewMatrix * instanceMatrix;
    // The discharge is seen edge-on from overhead. Compensate only the
    // thin pilot arc, leaving full thrust and the chase exposure alone.
    float cosine = abs(dot(normalize(bell[2].xyz), normalize(bell[3].xyz)));
    float edge = 1.0 - smoothstep(0.06, 0.78, cosine);
    float cold = 1.0 - smoothstep(0.0, 0.45, uDrive);
    vBank = vec3(float(gl_InstanceID), 1.0 - 0.28 * cold,
      (0.26 + 0.62 * uDrive + 0.24 * uBoost + 0.35 * edge * cold) * uRadiance);
    gl_Position = projectionMatrix * (bell * vec4(seat, 1.0));
  }
`;
const THROAT_FRAG = /* glsl */`
  precision highp float;
  varying vec2 vUv;
  varying vec3 vBank;
  uniform vec4 uStator;
  uniform vec2 uBellLoss;
  uniform vec3 uColor;
  uniform vec3 uCoreColor;
  uniform float uDrive;
  uniform float uBoost;
  uniform float uOpacity;

  void main() {
    // v is the profile station. Fine collector marks belong on the metal
    // outside the continuous channel and disappear before they can alias.
    float station = vUv.y * 8.0;
    float azimuth = vUv.x + 0.5;
    float pitch = azimuth * uStator.x + uStator.w;
    float shoe = abs(fract(pitch + 0.5) - 0.5);
    float aa = clamp(fwidth(pitch), 0.008, 0.26);
    float cut = 1.0 - smoothstep(uStator.y - aa, uStator.y + aa, shoe);
    float bevel = 1.0 - smoothstep(0.012, 0.06 + aa, abs(shoe - uStator.y));
    float visible = 1.0 - smoothstep(0.10, 0.29, aa);
    cut *= visible;
    bevel *= visible;
    float channel = abs(station - 5.45 - uDrive * 0.14) / uStator.z;
    float ring = 1.0 - smoothstep(0.46, 1.1, channel);
    float cathode = 1.0 - smoothstep(0.9, 1.7, station);
    float fins = 0.5 + 0.5 * cos(vUv.x * 87.96459);
    fins = mix(fins, 0.5, smoothstep(0.012, 0.04, fwidth(vUv.x)));
    float skirt = smoothstep(6.7, 7.2, station) * (1.0 - smoothstep(7.2, 8.0, station));
    float spill = 0.38 / (1.0 + 2.8 * channel * channel) + skirt * (0.08 + 0.29 * fins);
    // Stable pilot discharge where the gas and the hull lamp have cooled.
    // A lit ring is hardware. Full white still belongs to ignition.
    float lit = vBank.y;
    float energy = vBank.z;
    float white = 1.0 - smoothstep(0.12 + 0.14 * uBoost, 0.6, channel);
    vec3 discharge = mix(uColor, uCoreColor, white * (0.46 + 0.4 * uDrive));
    // A recessed hub, metal contacts interrupting the arc and one bright
    // pilot-current loop behind them. Only the gas heats up under thrust.
    float liner = smoothstep(1.5, 2.4, station) * (1.0 - smoothstep(3.2, 4.4, station));
    float pilot = 1.0 - smoothstep(0.03, 0.30, abs(station - 3.12));
    float bridge = cut * smoothstep(3.4, 4.7, station);
    vec3 alloy = mix(vec3(0.12,0.16,0.20), vec3(0.25,0.15,0.085), smoothstep(0.08,0.14,uStator.y));
    vec3 metal = alloy * (0.14 * liner + bridge * 0.64 + bevel * 1.33 * smoothstep(3.5,5.25,station));
    vec3 col = discharge * ring + uCoreColor * cathode * 0.85 + uColor * (spill + 0.49 * pilot);
    col = col * energy * (1.0 - bridge * 0.95) + metal;
    // Hull wear chars one sector on the first motor. Only an actual
    // drive failure cuts power to the bank. The same cut remains when
    // parked and never blinks on a reduced-flash frame.
    float breach = abs(fract(azimuth + 0.16 + station * 0.008) - 0.5);
    float width = uBellLoss.x * 0.23;
    float exposed = smoothstep(0.0,0.30,uBellLoss.x) * (1.0 - step(0.5,vBank.x)) * smoothstep(2.5,4.5,station);
    float scorched = exposed * (1.0 - smoothstep(width, width + 0.019, breach));
    float copper = exposed * (1.0 - smoothstep(0.005,0.025,abs(breach-width)));
    col *= (1.0 - 0.94 * scorched) * (1.0 - 0.91 * uBellLoss.y);
    col += vec3(0.66,0.12,0.025) * (copper * ring + 0.14 * scorched * fins);
    gl_FragColor = vec4(col, mix(0.97, lit * uOpacity, smoothstep(3.8,5.2,station)));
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

/** Use the same instanced channel geometry and material in flight and at shader bake time. */
export function createPlasmaThroatMesh(T = THREE, color = PLAYER_PLASMA_STREAM_RECIPE.throat.color) {
  // Radius and aft depth in bell radii. Local +Z is the exhaust axis.
  const geo = new T.LatheGeometry([
    new T.Vector2(0, 0.18), new T.Vector2(0.1, 0.18),
    new T.Vector2(0.17, 0.04), new T.Vector2(0.44, 0.02),
    new T.Vector2(0.57, 0.10), new T.Vector2(0.65, 0.18),
    new T.Vector2(0.84, 0.18), new T.Vector2(0.97, 0.10), new T.Vector2(1, -0.10),
  ], 28).rotateX(Math.PI / 2);
  const mat = new T.ShaderMaterial({
    uniforms: {
      uColor: { value: new T.Color(color[0], color[1], color[2]) },
      uCoreColor: { value: new T.Color(1, 0.99, 0.97) },
      uStator: { value: new T.Vector4().fromArray(STATOR.ship_kestrel) },
      uBellLoss: { value: new T.Vector2() },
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
    // Keep the shadowed hub between the pin and channel visible through the
    // additive column. The face falls back to the pilot current on release.
    blending: T.NormalBlending,
    side: T.DoubleSide,
    forceSinglePass: true,
    toneMapped: false,
  });
  const mesh = new T.InstancedMesh(geo, mat, THROAT_COUNT);
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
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

    this._camObj = null;
    this.group = null;
    // Every bell's throat lamp is one instance of one draw.
    this._throat = null;
    this._pilotOnly = false;
    this._throatPose = new NozzlePose(this.THREE);
    this._throatAim = new this.THREE.Vector3();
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
    this._ribbons = new PlasmaRibbonPlume(this.THREE, { ...rib, maxNozzles: THROAT_COUNT, pilot: true });
    this._fittedDrive = null;
    this._driveFittings = null;
    this._motor = null;
    this._burner = 0;
    this._driveCore = new this.THREE.Color();
    this._driveEdge = new this.THREE.Color();
    // Feed the history handoff the fitted drive colours, too. A warm hauler
    // otherwise gets the default blue splice immediately behind its engine.
    this._fittedRecipe = { ...this.recipe, volume: {
      coreColor: [0, 0, 0], midColor: [0, 0, 0], edgeColor: [0, 0, 0],
    } };
    this._trails = [];
    this._trailNozzles = [];
    this._nozzleCount = 0;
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
    this._lightSource = { x: 0, y: 0, z: 0, drive: 0, boost: 0, on: false, ramp: 1, plumeCore: null };

    const shockCfg = (this.recipe.jet || {}).shock || {};
    this._shock.amplitude = shockCfg.pinch != null ? shockCfg.pinch : 0;
    this._shockBaseAmp = this._shock.amplitude;
    this._shock.freqPerWU = shockCfg.pitchWU > 1e-3 ? Math.PI * 2 / shockCfg.pitchWU : 0;
    this._shock.decayPerWU = shockCfg.decayWU > 1e-3 ? 1 / shockCfg.decayWU : 0;
    this._shock.boostGain = shockCfg.boostGain != null ? shockCfg.boostGain : 0;
    this._clump = this.recipe.ribbon && this.recipe.ribbon.clump != null
      ? this.recipe.ribbon.clump : 0;

    for (let i = 0; i < THROAT_COUNT; i++) {
      this._trails.push(new ContrailTrail(this.THREE, {
        filamentScale: this._filamentScale,
        fissures: this._ribbons.material.uniforms.uFissures.value,
      }));
      this._trailNozzles.push({ x: 0, y: 0, z: 0, aftX: -1, aftY: 0, aftZ: 0 });
    }
    this._forge = new DriveForge(this.THREE, { count: this._trails.length });
    // All four histories, the collars and the live jet share a camera.
    const cam = this._ribbons.material.uniforms.uCamPos;
    for (const trail of this._trails) trail.material.uniforms.uCamPos = cam;
    this._forge.material.uniforms.uCamPos = cam;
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
    this._plumeShape = { live: false, steady: false, drive: 0, boost: 0, dash: 0, jetLength: 0, throatRadius: 0,
      spread: 0, radiance: 0, opacity: 0, centerData: null, centerCount: 0, shock: null, clump: 0 };
    this._ribbonShape = {};
    this._driveInputs = { alive: true };
    this._damage = {};
    this._lagInputs = { out: this._centerData, count: this._centerCount };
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
    this._camObj = camera;
    this._ribbons?.setCamera(camera);
  }

  setCameraPosition(x, y, z) {
    this._camObj = null;
    this._ribbons?.material.uniforms.uCamPos.value.set(x, y, z);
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

    // Contrails first, then the plume over them, then the discharge channels. Traversals that take the last
    // matching mesh therefore keep landing where they used to.
    for (let i = 0; i < this._trails.length; i++) this._trails[i].attach(this.group);
    this._forge.attach(this.group);
    this._ribbons.attach(this.group);
    if (this._camObj) {
      this._ribbons.setCamera(this._camObj);
    }

    const throatCfg = this.recipe.throat || {};
    const throatColor = throatCfg.color || [0.5, 0.9, 1];
    this._throat = createPlasmaThroatMesh(T, throatColor);
    this._throat.name = 'sf-plasma-throat';
    this.group.add(this._throat);
    this.group.traverse(node => { if (node.isMesh) node.__sfDriveGroup = this.group; });

    scene.add(this.group);
    return this.group;
  }

  reset() {
    this.sampler.clear();
    this._pilotOnly = false;
    this._active = false;
    this._pointCount = 0;
    this._pathErase = 0;
    this._ignition = 0;
    this._hasNozzle = false;
    this._lag.reset();
    this._lightSource.on = false;
    if (this._throat) { this._throat.visible = false; this._throat.count = 0; }
    // A parked bell makes this group visible again without a drive tick.
    // Retire the collar too, including the last displaced warm-up pose.
    this._forge?.updateNozzles(null, 0, null);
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
    this._lagInputs = null;
    if (this.group && this.group.parent) this.group.parent.remove(this.group);
    if (this._throat) {
      this._throat.geometry.dispose();
      this._throat.material.dispose();
      this._throat.dispose();
      this._throat = null;
    }
    this.group = null;
  }

  // The ship fit and worker picture both publish a replacement fittings
  // array on refit. Read the same equipment that lights the static nacelle.
  _readFittings(owner) {
    const fittings = owner?.data?.fittings ?? null;
    if (fittings === this._driveFittings) return;
    this._driveFittings = fittings;
    let motor = null, burner = 0;
    for (let i = 0; i < (fittings?.length ?? 0); i++) {
      const def = MODULE_BY_ID.get(fittings[i]);
      if (def?.slotType === 'engine' && FITTED_BURN[def.id]) motor = def;
      // Burst, its ram evolution, and the Reach Splitburner all buy
      // additional compression. Never expand the jet beyond its hull.
      if (def?.mods?.boostTopSpeedPct > burner) burner = def.mods.boostTopSpeedPct;
    }
    if (motor === this._motor && burner === this._burner) return;
    this._motor = motor;
    this._burner = burner;
    this._lightSource.plumeCore = motor?.visuals.glow ?? null;
    this._fittedDrive = this._idleProfile = null;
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
    // A slow scrape along a wall should not paint a rigid sideways bar
    // through the engine. Stop laying down cold samples below about one
    // radius per second. The old burn still retracts along its own path.
    const glideFloor = Math.max(6, Math.min(16, (owner?.radius || 14) * 0.9));
    const moving = speed > glideFloor && !!sockets?.length && !owner?.flags?.docked;
    if (!commanded && !moving && !this._active && !this.sampler.hasLive && (!this.group.visible || this._pilotOnly)) {
      return { live: 0, pathPoints: 0, continuous: true };
    }
    this._pilotOnly = false;
    const frameDt = Number.isFinite(dt) ? Math.max(0, Math.min(0.1, dt)) : 0;
    // A coast keeps heat in the bell without treating velocity as thrust.
    // Retros and a parked hull still cut the main drive.
    const coasting = !commanded && speed > 4 && !driveInfo?.retroOnly && !(driveInfo?.reverse > 0.05);
    // Everything the plume shows is driven off the smoothed envelope, including the throat glow. The
    // previous raw `Math.max` of live inputs is what made pressing forward a one-frame jump from
    // idle to full — the "clips from small to big instantly" this construction exists to fix.
    const input = this._driveInputs;
    input.throttle = Math.max(throttle, drive);
    input.speedNorm = Math.max(0, Math.min(1, driveInfo && driveInfo.speedDrive || 0));
    input.boosting = boost > 0.5;
    input.dashFired = !!driveInfo?.dashFired;
    input.stutter = driveInfo?.stutter || 0;
    input.coasting = coasting;
    integrateDriveEnvelope(this._env, input, frameDt);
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
    // One-shot ignition transient: the overpressure flare and shock train swell with the growing
    // boost, peak as it arrives, then settle.
    const ignitionDecay = ignCfg.decayPerS != null ? ignCfg.decayPerS : 3.6;
    this._ignition = Math.max(0, Math.min(1, this._ignition
      + Math.max(0, boostSm - prevBoost) * (1 + ignitionDecay * BOOST_GROW_S) - frameDt * ignitionDecay));
    const ignition = this._ignition;
    if (profileId) {
      this._readFittings(owner);
      // Only a changed fitting needs a recipe walk. The live stream, rim
      // and throat share the same heat envelope and existing materials.
      const jet = this._ribbons.material.uniforms;
      const rim = this._forge.material.uniforms;
      const throat = this._throat.material.uniforms;
      if (this._fittedDrive !== profileId) {
        this._fittedDrive = profileId;
        const profile = getEngineProfileBase(profileId);
        const pressure = BOOST_EXHAUST[profile.id] || BOOST_EXHAUST.engine_ion_small;
        const motor = this._motor && FITTED_BURN[this._motor.id];
        const burn = motor || pressure;
        jet.uPressure.value.set(0, pressure.spread * (motor?.width ?? 1),
          Math.min(6.28, burn.twist + 3 * this._burner), Math.min(5, burn.cells + 2.5 * this._burner));
        jet.uPressureColor.value.set(burn.edge);
        // Keep the pressure-dependent hot sheath from the engine recipe. The
        // luminous gas and its cooling filaments match the light on the hull.
        if (motor) {
          this._driveCore.set(this._motor.visuals.glow);
          this._driveEdge.set(motor.edge);
        } else {
          for (const layer of resolveThrusterRecipes(profileId).main.layers) {
            if (layer.role === 'core') this._driveCore.set(layer.colorHex);
            if (layer.role === 'sheath') this._driveEdge.set(layer.colorHex);
          }
        }
        jet.uMidColor.value.set(this._lightSource.plumeCore ?? profile.plumeCore);
        jet.uMidColor.value.toArray(this._fittedRecipe.volume.midColor);
        rim.uEdgeColor.value.copy(jet.uMidColor.value);
        throat.uColor.value.copy(jet.uMidColor.value);
        for (const trail of this._trails) {
          const ink = trail.material.uniforms;
          ink.uMidColor.value.copy(jet.uMidColor.value);
          ink.uEdgeColor.value.set(motor?.edge ?? profile.plumeHalo).lerp(jet.uMidColor.value, 0.35);
        }
      }
      const load = sustainedDriveLoad(activeDrive, boostSm, ignition);
      // Preserve the hot throat under load. The fitted drive tints the
      // fringe much more strongly than the white centre of the burn.
      jet.uCoreColor.value.setRGB(1, 0.99, 0.97).lerp(this._driveCore, load * 0.25);
      jet.uEdgeColor.value.copy(jet.uMidColor.value).multiplyScalar(0.4).lerp(this._driveEdge, load);
      jet.uCoreColor.value.toArray(this._fittedRecipe.volume.coreColor);
      jet.uEdgeColor.value.toArray(this._fittedRecipe.volume.edgeColor);
      rim.uCoreColor.value.copy(jet.uCoreColor.value);
      throat.uCoreColor.value.copy(jet.uCoreColor.value);
    }

    // One authority for "is the drive actually firing". The recipe used to carry its own idleFloor of
    // 0.04, below the envelope's idle glow of 0.06, so a parked ship read as emitting forever.
    const emitting = activeDrive >= EMIT_FLOOR && this._env.target > EMIT_FLOOR;
    // A coasting hull is not emitting. The flight record follows its motion anyway.
    const drifting = moving && !emitting;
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
    this._writeNozzles(list, nSock);
    const { x: nx, z: nz, aftX: ex, aftZ: ez } = this._trailNozzles[0];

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
    const dying = resolveDyingDrive(hullFrac, simTime, entityPhaseOffset(owner?.id), a11y, driveSubsystem, this._damage);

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
      ? Math.max(1, Math.min(2.2, driveInfo.paceStretch))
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
    // A run-up is meant to be seen coming from far off, so its flame may outgrow the cap with it.
    const maxTrailCapWU = hullLength * MAX_BOOST_TRAIL_HULL_MULT * trailScale * paceStretch;
    let reachTarget = baseLen * driveLen * boostLenMul * plumeBornRamp(activeDrive)
      * paceStretch
      * (1 + ignition * (ignCfg.lengthOvershoot != null ? ignCfg.lengthOvershoot : 0.24));
    // The top of a run-up adds a hull length and a half of fire, twice as wide. The jet's own length is a small
    // ship's: stretched on its own it stayed inside the Atlas's silhouette.
    const runUp = (paceStretch - 1) / 1.2;
    reachTarget += hullLength * 1.5 * runUp * runUp * plumeBornRamp(activeDrive);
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

    this.group.visible = true;

    // ---- Element builds ----------------------------------------------------------------------
    // The exhaust is swept ribbon sheets. Two earlier constructions were rejected here — camera-facing
    // sheets, which cannot self-occlude, and an isotropic raymarched volume, which can only ever
    // produce soft shoulders and so always read as smoke (VFX standard, bans B3 and B12).
    resolvePlumeShape(this._env, this._ribbonBase, this._ribbonShape);
    this._ribbonShape.emitting = emitting;
    this._ribbonShape.drifting = drifting;
    this._ribbonShape.stopped = !emitting && !moving;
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
    pShape.steady = !!(a11y?.reducedFlash || a11y?.reducedMotion);
    pShape.drive = rShape.drive;
    pShape.boost = rShape.boost;
    pShape.dash = rShape.dash;
    pShape.jetLength = Math.max(jetLen, 1e-3);
    pShape.throatRadius = rShape.throatRadius * this._filamentScale * 1.18 * (1 + runUp);
    pShape.spread = rShape.spread * this._filamentScale * 1.26 * (1 + runUp);
    pShape.radiance = slug.radiance * flareMul * dying.dim * (1 + 0.4 * runUp);
    // The pressure front follows the paid thrust, including the brief dash.
    // A cold bell and the idle/retro rigs never receive a second ignition.
    const pressure = this._ribbons.material.uniforms.uPressure.value;
    // The outer folds draw inward as the capacitor empties. Keep the
    // already-paid dash impulse, hot centre and release envelope intact.
    const tank = owner?.boost;
    const reserve = tank?.max > 0 && Number.isFinite(tank.energy)
      ? 0.62 + 0.38 * smoothstep(0, 0.30, tank.energy / tank.max) : 1;
    pressure.x = profileId && slug.live && !driveInfo?.retroOnly
      ? Math.min(1, Math.max(this._env.dash, boostSm * reserve)) * (a11y?.reducedMotion ? 0.58 : 1)
        * (1 + ignition * 0.42) * Math.min(1, jetLen / 7) : 0;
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
    this._ribbonShape.recipe = this._fittedDrive ? this._fittedRecipe : this.recipe;
    // The hot jet stays short. Allow the cooler flight record about four hull
    // lengths at cruise and six in boost, still limited by its one-second life.
    // At full Swarm rank keep the extra reach to one hull, even in boost.
    // The jet retains its rank scaling without multiplying the whole wake.
    const rankReach = (trailScale - 1) / 1.5;
    this._ribbonShape.maxVisibleSpanWU = hullLength * (3.9 + 2.1 * boostSm + rankReach);

    this._ribbonShape.shock = this._shock;
    const clump = low ? this._clump * LOW_CLUMP : this._clump;
    this._ribbonShape.clump = clump;
    pShape.centerData = this._centerData;
    pShape.shock = this._shock;
    pShape.clump = clump;

    const trailLive = this._drawPlume(nSock, frameDt, motionScroll, throatLive && !!list);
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
    ls.drive = Math.max(activeDrive, this._throatGlow);
    ls.boost = boostSm;

    if (this._throat.visible) {
      const throatCfg = this.recipe.throat;
      const tu = this._throat.material.uniforms;
      seatDischarge(tu, owner, driveSubsystem);
      tu.uDrive.value = this._throatGlow;
      tu.uBoost.value = boostSm;
      tu.uOpacity.value = (throatCfg?.opacity ?? 0.9) * flashScale;
      tu.uRadiance.value = (throatCfg?.radiance ?? 2.4)
        * (1 + boostSm * 0.35 + ignition * 0.55) * flashScale * dying.dim;
    }

    this._pointCount = trailLive;
    return {
      live: this._pointCount,
      continuous: true,
      medium: 'ribbon-sheets',
      pointCount: this._pointCount,
      construction: 'swept-ribbon-sheets',
      jetLengthWU: jetLen,
      ribbons: this._ribbons.ribbons,
      ribbonStations: this._ribbons.stations,
      plumeSeconds: this._ribbons.plumeSeconds,
      spool: this._env.spool,
      dash: this._env.dash,
      ignition,
    };
  }

  _writeNozzles(list, nSock) {
    let changed = this._nozzleCount !== nSock;
    this._nozzleCount = nSock;
    const reference = this.recipe.throat?.radiusWU ?? this._ribbonBase.throatRadius;
    for (let i = 0; i < nSock; i++) {
      const socket = list ? list[i] : this._fallbackNozzle;
      const bell = this._trailNozzles[i];
      const ax = Number.isFinite(socket.ax) ? socket.ax : 1;
      const ay = Number.isFinite(socket.ay) ? socket.ay : 0;
      const az = Number.isFinite(socket.az) ? socket.az : 0;
      const len = Math.hypot(ax, ay, az);
      const x = socket.x || 0, y = socket.y || 0, z = socket.z || 0;
      const aftX = len ? -ax / len : -1, aftY = len ? -ay / len : 0, aftZ = len ? -az / len : 0;
      const radius = socket.bellRadiusWU || 0;
      changed ||= bell.bellRadiusWU !== radius || bell.x !== x || bell.y !== y || bell.z !== z
        || bell.aftX !== aftX || bell.aftY !== aftY || bell.aftZ !== aftZ;
      bell.bellRadiusWU = radius;
      bell.seatScale = radius > 0 && reference > 0 ? radius / reference : 1;
      bell.x = x; bell.y = y; bell.z = z;
      bell.aftX = aftX; bell.aftY = aftY; bell.aftZ = aftZ;
    }
    return changed;
  }

  // A committed actor can move across several presents while world time
  // holds. Record its real path, keeping heat, ignition and all ages frozen.
  repose(poses, count, owner) {
    if (!this._active || !this.group?.visible || !count || this._owner !== owner) return false;
    const nSock = Math.min(count, this._trailNozzles.length);
    if (!this._writeNozzles(poses, nSock)) return false;
    this._pointCount = this._drawPlume(nSock, 0, 0, this._lightSource.on);
    return true;
  }

  _drawPlume(nSock, frameDt, motionScroll, showThroat) {
    const nozzle = this._trailNozzles[0];
    const { x: nx, y: ny, z: nz, aftX: ex, aftY: ey, aftZ: ez } = nozzle;
    this._prevNx = this._lightSource.x = nx;
    this._prevNy = this._lightSource.y = ny;
    this._prevNz = this._lightSource.z = nz;
    this._hasNozzle = true;
    const slug = this._slug;
    const jetLen = slug.length;
    const pShape = this._plumeShape;
    // Borrow these live draw buffers only for the current deck-light pass.
    this._lightSource.spine = pShape;
    this._lightSource.bells = nSock;
    this._lightSource.nozzles = this._trailNozzles;
    const jetCfg = this.recipe.jet || {};

    // Multiple bells meet the same hot jet boundary. Consume its scratch
    // immediately, keeping each trail's own birth phase and seam age.
    const shape = this._ribbonShape;
    shape.jetHandoff = nSock > 1 && (shape.emitting || shape.drifting) ? resolveJetHandoff(shape.recipe, shape) : null;
    let trailLive = 0;
    for (let ti = 0; ti < this._trails.length; ti++) {
      const trail = this._trails[ti];
      trail.update(frameDt, ti < nSock ? this._trailNozzles[ti] : null, shape);
      if (ti < nSock) trailLive = Math.max(trailLive, trail.liveSampleCount());
    }
    shape.jetHandoff = null;
    this._forge.updateNozzles(this._trailNozzles, nSock, shape);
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
      const lag = this._lagInputs;
      lag.x = nx; lag.y = ny; lag.z = nz;
      lag.aftY = ey;
      lag.heading = Math.atan2(ez, ex);
      lag.nowS = this._time;
      lag.tipAgeS = tipAge;
      lag.jetLength = jetLen;
      lag.rootOffset = slug.rootOffset;
      lag.maxBendRad = lagCfg.maxBendRad ?? 1.4;
      this._lagTipBend = this._lag.buildCenterline(lag);
    }
    // The jet, standing off the bell. Short by construction. Reduced motion slows the sheet's own
    // flow clock (the same 0.12 rate the retro jets use); throttle response and length stay live.
    this._ribbons.setCamera(this._camObj);
    this._ribbons.update(frameDt * motionScroll, nozzle, pShape, this._trailNozzles, nSock);

    this._poseChannels(showThroat ? Math.min(nSock, THROAT_COUNT) : 0);
    return trailLive;
  }

  // A parked craft shows only the recessed annular face. Use the same
  // instance buffer, socket poses and flight shader as the burn. Never
  // enter the path sampler, forge, wake history or light budget for this.
  presentIdleBells(row) {
    if (!this._throat || !this.group) return;
    if (!row) {
      if (this._pilotOnly) this.reset();
      return;
    }
    if (this._active && this._owner !== row.entity) this.reset();
    if (this._lightSource.on && this._active) return;
    const plume = row.plume;
    const count = Math.min(THROAT_COUNT, plume.count);
    if (!count) return;
    const changed = this._writeNozzles(plume.poses, count);
    if (!this._pilotOnly || changed || !this._throat.visible) this._poseChannels(count);
    const u = this._throat.material.uniforms;
    seatDischarge(u, row.entity, row.drive?.driveSubsystem);
    this._readFittings(row.entity);
    if (!this._pilotOnly || this._idleProfile !== row.profileId) {
      this._idleProfile = row.profileId;
      const profile = row.profileId && getEngineProfileBase(row.profileId);
      if (profile) u.uColor.value.set(this._lightSource.plumeCore ?? profile.plumeCore);
      u.uDrive.value = u.uBoost.value = 0;
      u.uOpacity.value = this.recipe.throat?.opacity ?? .9;
      u.uRadiance.value = this.recipe.throat?.radiance ?? 2.4;
    }
    this._pilotOnly = true;
    this.group.__sfDriveOwner = row.entity;
    this.group.visible = true;
  }

  _poseChannels(throatCount) {
    const { x:nx, y:ny, z:nz } = this._trailNozzles[0];
    const throat = this._throat;
    const tPose = this._throatPose;
    if (throatCount > 0) {
      // The draw sits at the first bell so the transparent sort sees the lamp where it is; each
      // instance is its bell relative to that.
      throat.position.set(nx, ny, nz);
      const fallbackRadius = this.recipe.throat?.radiusWU ?? this._ribbonBase.throatRadius;
      let changed = false;
      for (let ti = 0; ti < throatCount; ti++) {
        const bell = this._trailNozzles[ti];
        tPose.scale.setScalar(bell.bellRadiusWU || fallbackRadius);
        tPose.position.set(bell.x - nx, bell.y - ny, bell.z - nz);
        this._throatAim.set(bell.aftX, bell.aftY, bell.aftZ).add(tPose.position);
        if (writeNozzlePose(throat, ti, tPose.aimAt(this._throatAim))) changed = true;
      }
      if (changed) throat.instanceMatrix.needsUpdate = true;
    }
    throat.count = throatCount;
    throat.visible = throatCount > 0;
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
