/**
 * Batched continuous thruster plume — zero per-frame object allocation after init.
 *
 * Per-layer InstancedMesh + material groups bind declared texture, blend, intensity,
 * opacity, softEdge, and flipbook metadata. Camera-facing axial billboard geometry.
 */

import {
  sampleThrottleInto,
  integrateDriveState,
  compileDriveRates,
  integrateModeWeights,
  integrateSourceLift,
  SOURCE_RELEASE_COMMAND,
  resolveDriveMode,
  blendDriveModeHeat,
  sustainedDriveLoad,
  DRIVE_HEAT_ROLE_WHITE,
  DRIVE_HEAT_ROLE_COOL,
  DRIVE_HEAT_DEFAULT_ROLE_WHITE,
  DRIVE_HEAT_DEFAULT_ROLE_COOL,
} from './throttleResponse.js';
import {
  resolveDyingDrive,
  applyDyingDriveToSlot,
} from './dyingDrive.js';
import {
  compileAccessibilityTables,
  createPresentationScratch,
  resolveAccessibilityPresentationInto,
} from './accessibility.js';
// sampleThrottleInto + resolveAccessibilityPresentationInto also used by sampleRadiance
import {
  createFlowFlipbookMaterial,
  LAYER_ROLE_PACK,
  computeLayerRadiance,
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
  registerDynamicBufferOwner,
  replaceDynamicBufferAttribute,
  unregisterDynamicBufferOwner,
} from '../../dynamicBufferRanges.js';

const ROLE_ORDER = ['core', 'inner', 'sheath', 'vapor', 'distortion'];
// Module-owned drive-mode-heat scratch: written once per writeEntity, read per slot. No allocation.
const DRIVE_HEAT_SCRATCH = { whitePush: 0, cool: 0 };
const QUALITY_TIERS = ['high', 'medium', 'low'];
const PLUME_INSTANCE_STRIDE = 21;
const PLUME_OFFSET_OFFSET = 0;
const PLUME_AXIS_SCALE_OFFSET = 3;
const PLUME_PARAMS_OFFSET = 7;
const PLUME_DYNAMICS_OFFSET = 11;
const PLUME_COLOR_OFFSET = 15;
const PLUME_SPIN_OFFSET = 18;
const PLUME_WARMTH_OFFSET = 20;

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

/**
 * TUMBLING SHIPS CORKSCREW (PQ-139.04, enemy card-plume half).
 *
 * The player's contrail already corkscrews (contrailTrail.js). Enemy hulls draw card plumes
 * with no recorded history, so their spin had no read at all. Each card carries a per-instance
 * spin pair (amp, phase) and the vertex shader bows it sideways by
 * `amp * sin(phase - along * SPIN_WOBBLE_WAVENUMBER)`, so a spun hostile's plume draws a
 * helix with the period of the spin a viewer sees. Zero at rest is bit-identical: amp 0
 * contributes an exact zero displacement.
 */
export const SPIN_WOBBLE_REF_RAD_S = 2.0;
export const SPIN_WOBBLE_AMP_WU = 4.5;
export const SPIN_WOBBLE_REDUCED_MOTION_SCALE = 0.35;

/** Lateral wobble amplitude (WU) for a spin rate. Pure; zero at rest and for non-finite input. */
export function spinWobbleAmp(spin, reducedMotion = false) {
  const s = Number.isFinite(spin) ? Math.abs(spin) : 0;
  const amp = Math.min(1, s / SPIN_WOBBLE_REF_RAD_S) * SPIN_WOBBLE_AMP_WU;
  if (!(amp > 0)) return 0;
  return amp * (reducedMotion ? SPIN_WOBBLE_REDUCED_MOTION_SCALE : 1);
}

/**
 * PER-ENTITY PHASE.
 *
 * `_socketPhase` is indexed by socket NUMBER, so socket 0 of every ship in a family got the same
 * value. Phase seeds the advection field, the flipbook cell and (now) the per-instance extent, so
 * a formation of one hull type animated in perfect lockstep — every plume a frame-exact copy of
 * the one beside it, all of them ending at the same station. Mixing the entity's own id in breaks
 * that without costing a byte of bandwidth, and hands the fragment's reach hash a seed that
 * differs per ship as well as per socket and per role.
 *
 * Memoized because the steady-state write path must not allocate: a Map lookup does not, and the
 * insert happens once per entity. Cleared wholesale if it ever grows past a sane fleet, so a long
 * session with churning ids cannot leak.
 */
const ENTITY_PHASE = new Map();
const ENTITY_PHASE_MAX = 512;

export function entityPhaseOffset(entityId) {
  if (entityId == null) return 0;
  const cached = ENTITY_PHASE.get(entityId);
  if (cached !== undefined) return cached;
  let h = 2166136261;
  if (typeof entityId === 'number') {
    h = Math.imul(h ^ ((entityId | 0) + 0x9e3779b9), 16777619);
    h = Math.imul(h ^ (h >>> 13), 16777619);
  } else {
    const s = String(entityId);
    for (let i = 0; i < s.length; i++) {
      h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    }
  }
  const phase = ((h >>> 0) % 977) / 977;
  if (ENTITY_PHASE.size >= ENTITY_PHASE_MAX) ENTITY_PHASE.clear();
  ENTITY_PHASE.set(entityId, phase);
  return phase;
}

/**
 * Parse #RRGGBB into preallocated rgb array.
 */
function hexToRgb(hex, out) {
  if (typeof hex === 'string' && hex.length >= 7) {
    out[0] = parseInt(hex.slice(1, 3), 16) / 255;
    out[1] = parseInt(hex.slice(3, 5), 16) / 255;
    out[2] = parseInt(hex.slice(5, 7), 16) / 255;
  } else {
    out[0] = 0.4;
    out[1] = 0.8;
    out[2] = 1.0;
  }
}

/**
 * Pure allocation accounting used by tests without Three.js.
 * Compiles recipe layer tables at construction.
 */
export class PlumeSlotPool {
  /**
   * @param {object} recipe validated recipe
   * @param {{ maxSockets?: number, maxLayers?: number }} opts
   */
  constructor(recipe, opts = {}) {
    this.recipe = recipe;
    this.maxSockets = opts.maxSockets ?? 4;
    this.maxLayers = opts.maxLayers ?? 5;
    this.capacity = this.maxSockets * this.maxLayers;
    this.activeCount = 0;
    this._allocCount = 0;
    this._frameAllocs = 0;

    // Precompile layer descriptors (stable identity)
    this._a11yTables = compileAccessibilityTables(recipe);
    this._driveRates = { driveRise: 9.5, driveFall: 4.2, boostRise: 8.5, boostFall: 3.6 };
    compileDriveRates(recipe, this._driveRates);
    this._presentation = createPresentationScratch(8);
    this._emptyA11y = {
      reducedMotion: false,
      reducedFlash: false,
      lowQuality: false,
      qualityTier: 'high',
    };

    // Per-role compiled scalars (index by ROLE_ORDER)
    this._layerRole = new Array(this.maxLayers);
    this._layerIndex = Object.create(null);
    this._heatWhite = new Float32Array(this.maxLayers);
    this._heatCool = new Float32Array(this.maxLayers);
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
    this._layerFlipbook = new Uint8Array(this.maxLayers);
    this._layerFlipCols = new Uint8Array(this.maxLayers);
    this._layerFlipRows = new Uint8Array(this.maxLayers);
    this._layerFlipFps = new Float32Array(this.maxLayers);
    this._layerCount = 0;

    const layers = recipe.layers || [];
    for (let i = 0; i < layers.length && this._layerCount < this.maxLayers; i++) {
      const L = layers[i];
      const idx = this._layerCount++;
      this._layerRole[idx] = L.role;
      this._layerIndex[L.role] = idx;
      this._heatWhite[idx] = DRIVE_HEAT_ROLE_WHITE[L.role] ?? DRIVE_HEAT_DEFAULT_ROLE_WHITE;
      this._heatCool[idx] = DRIVE_HEAT_ROLE_COOL[L.role] ?? DRIVE_HEAT_DEFAULT_ROLE_COOL;
      this._layerEnabled[idx] = L.enabled === false ? 0 : 1;
      this._layerIntensity[idx] = L.intensity ?? 1;
      this._layerOpacity[idx] = L.opacity ?? 0.5;
      this._layerSoftEdge[idx] = L.softEdge ?? 0.28;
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
      const isFlip = L.texture?.mode === 'flipbook';
      this._layerFlipbook[idx] = isFlip ? 1 : 0;
      this._layerFlipCols[idx] = L.texture?.cols || 4;
      this._layerFlipRows[idx] = L.texture?.rows || 4;
      this._layerFlipFps[idx] = L.texture?.fps || 16;
      this._allocCount += 1;
    }

    // One advection phase per socket, shared by every layer drawn at that nozzle. The shader's
    // warp/noise fields are all keyed off phase, so giving each role its own value made the core,
    // inner, sheath, and vapor churn independently — four separate plumes stacked on one axis.
    // Sharing it per socket is what lets the layers resolve as a single coherent body of liquid,
    // while distinct sockets keep their own field so twin nozzles do not mirror each other.
    this._socketPhase = new Float32Array(this.maxSockets);
    for (let s = 0; s < this.maxSockets; s++) this._socketPhase[s] = (s * 0.37) % 1;

    /** @type {object[]} */
    this.slots = new Array(this.capacity);
    for (let i = 0; i < this.capacity; i++) {
      this.slots[i] = {
        alive: false,
        socketIndex: 0,
        layerIndex: 0,
        layerRole: 'core',
        offset: [0, 0, 0],
        axis: [-1, 0, 0],
        length: 1,
        width: 0.4,
        throttle: 0,
        phase: (i % 17) * 0.037,
        color: [0.4, 0.8, 1.0],
        intensity: 1,
        opacity: 0.5,
        softEdge: 0.28,
        // Per-instance continuum dynamics (uploaded as instanceDynamics / params.w)
        flowSpeed: 1,
        turbulence: 0.5,
        coreSheath: 0.8,
        dissipation: 1,
        boostBlend: 0,
        mode: 'idle',
        // Spin wobble (PQ-139.04): amp 0 at rest, phase accumulated on the owning ship.
        spinAmp: 0,
        spinPhase: 0,
        // Hot hostile drive (fh2-x-read-the-enemy-2): 0 cool, 1 the hull's warm trim.
        warmth: 0,
      };
      this._allocCount += 1;
    }

    this._driveState = { plumeDrive: 0, boostBlend: 0, ignition: 0 };
    this._scratchSample = {
      throttle: 0,
      length: 0,
      width: 0,
      turbulence: 0,
      coreSheathBalance: 0,
      dissipation: 0,
      flowSpeed: 0,
      effectiveDrive: 0,
      mode: 'idle',
    };
    this._throttleFlags = {
      reducedMotion: false,
      reducedFlash: false,
      lowQuality: false,
      qualityTier: 'high',
      boostBlend: 0,
      boost: 0,
      cruise: 0,
      reverse: 0,
      retroOnly: false,
      brake: 0,
      speedDrive: 0,
      drive: 0,
      throttle: 0,
      mode: null,
    };
    this._writeFlags = this._emptyA11y;
    this._batchBoostMax = 0;
    this._batchDriveMax = 0;
    this._entityWrites = 0;
    // Presentation clock of the owning system, read by the idle breathe.
    this.clock = 0;
    this._fallbackSocket = { x: 0, y: 0, z: 0, ax: -1, ay: 0, az: 0 };
    this._result = {
      activeCount: 0,
      sample: this._scratchSample,
      drive: 0,
      boostBlend: 0,
      mode: 'idle',
      entityWrites: 0,
      frameAllocations: 0,
      roles: this._presentation.roles,
      roleCount: 0,
      presentation: this._presentation,
    };

    this._activeLayers = new Int32Array(this._presentation.roles.length);
    this._activeLayerCount = 0;
    this._previousActive = 0;
    this._dying = {};
  }

  get allocationCount() {
    return this._allocCount;
  }

  beginFrame() {
    this._frameAllocs = 0;
    this._previousActive = this.activeCount;
    this.activeCount = 0;
  }

  get frameAllocations() {
    return this._frameAllocs;
  }

  /**
   * Find compiled layer index by role string. No allocation.
   */
  _findLayerIndex(role) {
    return this._layerIndex[role] ?? -1;
  }

  /**
   * Begin a multi-entity batch write. Call writeEntity zero+ times, then endWrite.
   * @param {object} a11y
   */
  beginWrite(a11y) {
    this.beginFrame();
    this._writeFlags = a11y || this._emptyA11y;
    this._batchBoostMax = 0;
    this._batchDriveMax = 0;
    this._entityWrites = 0;
    resolveAccessibilityPresentationInto(
      this.recipe,
      this._writeFlags,
      this._presentation,
      this._a11yTables,
    );
    // Every hull in this family uses the same enabled layers and presentation order.
    this._activeLayerCount = 0;
    for (let r = 0; r < this._presentation.roleCount; r++) {
      const li = this._findLayerIndex(this._presentation.roles[r]);
      if (li >= 0 && this._layerEnabled[li]) this._activeLayers[this._activeLayerCount++] = li;
    }
  }

  /**
   * Append one entity's sockets into the shared pool. Mutates `driveState` in place.
   * @param {number} throttle
   * @param {Array|null} sockets
   * @param {number} dt
   * @param {number} boost
   * @param {{ plumeDrive:number, boostBlend:number }} driveState
   * @param {object|null} driveSignals
   * @param {number} [socketBudget] remaining sockets allowed for this entity
   */
  writeEntity(throttle, sockets, dt, boost, driveState, driveSignals, socketBudget) {
    const flags = this._writeFlags || this._emptyA11y;
    const state = driveState || this._driveState;
    const signals = driveSignals || null;
    // Commanded forward authority (never smoothed residual). Prefer signals.throttle.
    const commandThrottle = signals && signals.throttle != null
      ? Math.max(0, signals.throttle)
      : Math.max(0, throttle || 0);
    const boostTarget = signals && signals.boost != null ? signals.boost : (boost || 0);
    // A drive starting from cold (or a fleet slot handed to another hull) has nothing to let go of.
    if (state.sourceLift > 0 && !(state.plumeDrive > 0)) {
      state.sourceLift = 0;
      state.releaseFrom = 0;
    }
    integrateDriveState(state, throttle || 0, boostTarget, dt || 0, this._driveRates);

    // Fill persistent throttle scratch — resolveDriveMode/sampleThrottleInto read this object.
    const tf = this._throttleFlags;
    tf.reducedMotion = !!flags.reducedMotion;
    tf.reducedFlash = !!flags.reducedFlash;
    tf.lowQuality = !!flags.lowQuality;
    tf.qualityTier = flags.qualityTier || 'high';
    tf.boostBlend = state.boostBlend;
    tf.boost = boostTarget;
    tf.cruise = signals ? (signals.cruise || 0) : 0;
    tf.reverse = signals ? (signals.reverse || 0) : 0;
    tf.retroOnly = !!(signals && signals.retroOnly);
    tf.brake = signals ? (signals.brake || 0) : 0;
    tf.speedDrive = signals ? (signals.speedDrive || 0) : 0;
    tf.drive = state.plumeDrive; // residual / smoothed energy
    tf.throttle = commandThrottle; // commanded — brake mode key
    tf.mode = signals && signals.mode ? signals.mode : null;
    // The dying tell (inf-dying-drive): hull truth and its own sputter clock ride the
    // signals the fleet already forwards (the ship record). Unknown fields read intact.
    tf.hullFrac = signals && Number.isFinite(signals.hullFrac) ? signals.hullFrac : 1;
    tf.sputterPhase = signals && Number.isFinite(signals.sputterPhase) ? signals.sputterPhase : 0;
    tf.entityPhase = signals && signals.entityId != null ? entityPhaseOffset(signals.entityId) : 0;
    // No object literal: mode resolver reads the same scratch.
    if (!tf.mode) tf.mode = resolveDriveMode(tf, this.recipe);
    // Crossfade the structural mode (brake x0.42, reverse x0.08, ...) instead of stepping it.
    tf.modeWeights = integrateModeWeights(state, tf.mode, dt || 0);
    sampleThrottleInto(this.recipe, state.plumeDrive, tf, this._scratchSample);

    if (state.boostBlend > this._batchBoostMax) this._batchBoostMax = state.boostBlend;
    if (state.plumeDrive > this._batchDriveMax) this._batchDriveMax = state.plumeDrive;

    const sample = this._scratchSample;
    const geo = this.recipe.geometry;
    const boostBlend = state.boostBlend;
    const intensityScale = this._presentation.intensityScale;
    const socketList = sockets && sockets.length ? sockets : null;
    const budget = Number.isFinite(socketBudget) ? socketBudget : this.maxSockets;
    const nSockets = socketList
      ? Math.min(socketList.length, budget, this.maxSockets)
      : Math.min(1, budget);

    // Per-entity dynamics captured once then written into every slot for this entity.
    const dynMode = sample.mode || tf.mode || 'accel';
    // Steady-state heat of the drive mode, blended with the same mode weights that crossfade the
    // structure. Applied per slot below: boost burns white-hot, idle/brake/reverse cool.
    const heat = blendDriveModeHeat(tf.modeWeights, dynMode, DRIVE_HEAT_SCRATCH);
    const load = sustainedDriveLoad(state.plumeDrive, boostBlend, state.ignition);
    const white = Math.max(heat.whitePush, state.ignition * 0.65) * (1 - load * 0.94);
    // A drive can fail even at full hull. Only the fitted drive can miss a beat.
    const dying = resolveDyingDrive(tf.hullFrac, tf.sputterPhase, tf.entityPhase, flags, signals?.driveSubsystem, this._dying);
    // One-shot overpressure from integrateDriveState. Bounded here as well as there, because a
    // caller supplying its own driveState object is not obliged to have run through that path.
    const ignition = Math.max(0, Math.min(1, state.ignition || 0));
    // Spin wobble (PQ-139.04): the fleet ship record carries its raw angVel (`spin`) and the
    // phase it accumulated (`spinPhase`). Zero amp at rest keeps the card bit-identical.
    const spinAmp = spinWobbleAmp(signals ? signals.spin : 0, !!flags.reducedMotion);
    const spinPhase = signals && Number.isFinite(signals.spinPhase) ? signals.spinPhase : 0;
    // A hostile hull burns hot (fh2-x-read-the-enemy-2): the fleet ship record carries the
    // warmth with its warm trim RGB; every layer then takes the trim colour outright and the
    // shader swaps its cool temperature zones for the warm ramp. 0 leaves the cool drive as authored.
    const warmth = signals && signals.factionWarmth > 0 ? Math.min(1, signals.factionWarmth) : 0;
    // De-synchronise this ship from every other ship of its family (see entityPhaseOffset).
    const entityPhase = tf.entityPhase;

    // A fleet hull lets go at the source. Set-dressing batches rescale their cards after this write,
    // so only a ship record that owns this drive state lifts its root.
    const lift = signals && signals.driveState === state
      ? integrateSourceLift(state, commandThrottle <= SOURCE_RELEASE_COMMAND
        && !((throttle || 0) > SOURCE_RELEASE_COMMAND), dt || 0)
      : 0;
    // An idling bell breathes on its own ship's phase, and only as far as that ship is idling, so a
    // family never pulses together and an idle neighbour cannot dim a burning one.
    const idleWeight = tf.modeWeights[0];
    const breathe = idleWeight > 0.002 && !flags.reducedMotion
      ? 1 - idleWeight * 0.16 * (1 - Math.sin(this.clock * 2.1 + entityPhase * Math.PI * 2))
      : 1;

    // A layer's shape, colour and drive are common to all nozzles on this hull.
    // Stride across sockets so consumers still see socket-major, then layer-major order.
    const layers = this._activeLayerCount;
    const start = this.activeCount;
    const end = Math.min(this.capacity, start + Math.max(0, Math.ceil(nSockets)) * layers);
    const layering = this.recipe.identity?.layeringCharacter;
    const motion = flags.reducedMotion ? this.recipe.accessibility?.reducedMotion : null;
    const drive = sample.effectiveDrive + boostBlend * (layering?.boostStructuralDrive ?? 0) + ignition * 0.3;
    for (let r = 0; r < layers && start + r < end; r++) {
      const li = this._activeLayers[r];
      const role = this._layerRole[li];
      const boostLength = layering?.boostLengthGain?.[role] ?? 0;
      const boostWidth = layering?.boostWidthGain?.[role] ?? 0;
      // Spend ignition on reach and structure, never on brightness.
      const reach = geo.baseLength * sample.length * this._layerLengthScale[li]
        * (1 + boostBlend * boostLength) * (1 + ignition * 0.22) * (motion?.roleLengthScale?.[role] ?? 1);
      const shift = lift > 0 ? reach * lift : 0;
      const length = reach - shift;
      const width = geo.baseWidth * sample.width * this._layerWidthScale[li]
        * (1 + boostBlend * boostWidth) * (motion?.roleWidthScale?.[role] ?? 1);
      const intensity = this._layerIntensity[li] * intensityScale;
      const softEdge = this._layerSoftEdge[li] + this._presentation.softEdgeBoost;
      const flowSpeed = sample.flowSpeed * (this._layerScroll[li] / 2.4);
      const first = this.slots[start + r];
      const color = first.color;
      // Recipe RGB blended with precomputed faction thruster RGB (no object alloc).
      // Core stays white-hot (light blend); sheath/vapor carry more faction identity.
      const br = this._layerColor[li * 3];
      const bg = this._layerColor[li * 3 + 1];
      const bb = this._layerColor[li * 3 + 2];
      const fr = signals && Number.isFinite(signals.factionR) ? signals.factionR : br;
      const fg = signals && Number.isFinite(signals.factionG) ? signals.factionG : bg;
      const fb = signals && Number.isFinite(signals.factionB) ? signals.factionB : bb;
      let factionBlend = 0.28;
      if (role === 'core') factionBlend = 0.12;
      else if (role === 'inner') factionBlend = 0.28;
      else if (role === 'sheath') factionBlend = 0.38;
      else if (role === 'vapor') factionBlend = 0.32;
      else factionBlend = 0.15;
      factionBlend += (1 - factionBlend) * warmth;
      const ib = 1 - factionBlend;
      color[0] = br * ib + fr * factionBlend;
      color[1] = bg * ib + fg * factionBlend;
      color[2] = bb * ib + fb * factionBlend;
      const roleWhite = white * this._heatWhite[li];
      const roleCool = heat.cool * this._heatCool[li];
      if (roleWhite > 0) {
        color[0] += (1 - color[0]) * roleWhite;
        color[1] += (1 - color[1]) * roleWhite;
        color[2] += (1 - color[2]) * roleWhite;
      }
      if (roleCool > 0) {
        const keep = 1 - roleCool;
        color[0] *= keep;
        color[1] *= keep;
        color[2] *= keep;
      }
      if (breathe !== 1) {
        color[0] *= breathe;
        color[1] *= breathe;
        color[2] *= breathe;
      }
      // Sputter follows the maneuver heat, with one phase for all bells on a hull.
      first.turbulence = sample.turbulence;
      if (dying.fail) applyDyingDriveToSlot(first, dying);
      for (let index = start + r, s = 0; index < end; index += layers, s++) {
        const slot = this.slots[index];
        const sock = socketList ? socketList[s] : this._fallbackSocket;
        slot.alive = true;
        slot.hullId = signals?.entityId;
        slot.hullLife = signals?.generation;
        slot.socketIndex = s;
        slot.layerIndex = li;
        slot.layerRole = role;
        slot.phase = (this._socketPhase[s] + entityPhase) % 1;
        slot.axis[0] = sock.ax;
        slot.axis[1] = sock.ay;
        slot.axis[2] = sock.az;
        // Lift the root along -axis, leaving the far end in place.
        slot.offset[0] = lift > 0 ? sock.x - sock.ax * shift : sock.x;
        slot.offset[1] = lift > 0 ? sock.y - sock.ay * shift : sock.y;
        slot.offset[2] = lift > 0 ? sock.z - sock.az * shift : sock.z;
        slot.length = length;
        slot.width = width;
        slot.throttle = drive;
        slot.intensity = intensity;
        slot.opacity = this._layerOpacity[li];
        slot.softEdge = softEdge;
        slot.spinAmp = spinAmp;
        slot.spinPhase = spinPhase;
        slot.warmth = warmth;
        if (s > 0) {
          slot.color[0] = color[0];
          slot.color[1] = color[1];
          slot.color[2] = color[2];
          slot.turbulence = first.turbulence;
        }
        slot.flowSpeed = flowSpeed;
        slot.coreSheath = sample.coreSheathBalance;
        slot.dissipation = sample.dissipation;
        slot.boostBlend = boostBlend;
        slot.mode = dynMode;
      }
    }
    this.activeCount = end;
    this._entityWrites += 1;
    return layers ? Math.ceil((end - start) / layers) : 0;
  }

  endWrite() {
    for (let i = this.activeCount; i < this._previousActive; i++) this.slots[i].alive = false;
    // Mirror last entity sample for single-entity callers; batch max for fleet uniforms.
    this._driveState.plumeDrive = this._batchDriveMax;
    this._driveState.boostBlend = this._batchBoostMax;
    this._result.activeCount = this.activeCount;
    this._result.sample = this._scratchSample;
    this._result.drive = this._batchDriveMax;
    this._result.boostBlend = this._batchBoostMax;
    this._result.mode = this._scratchSample.mode || 'idle';
    this._result.entityWrites = this._entityWrites || 0;
    this._result.frameAllocations = this._frameAllocs;
    this._result.roles = this._presentation.roles;
    this._result.roleCount = this._presentation.roleCount;
    this._result.presentation = this._presentation;
    return this._result;
  }

  /**
   * Single-entity convenience (preserves prior API). No allocation.
   */
  update(throttle, sockets, a11y, dt, boost, driveSignals) {
    this.beginWrite(a11y);
    this.writeEntity(throttle, sockets, dt, boost, this._driveState, driveSignals, this.maxSockets);
    return this.endWrite();
  }

  resetDrive() {
    this._driveState.plumeDrive = 0;
    this._driveState.boostBlend = 0;
    this._driveState.ignition = 0;
  }
}

/**
 * Three.js-backed continuous plume: one InstancedMesh per recipe layer.
 */
export class ContinuousPlumeSystem {
  /**
   * @param {typeof import('three')} THREE
   * @param {object} recipe
   * @param {object} [opts]
   */
  constructor(THREE, recipe, opts = {}) {
    this.THREE = THREE;
    this.recipe = recipe;
    this.pool = new PlumeSlotPool(recipe, {
      maxSockets: opts.maxSockets ?? 4,
      maxLayers: opts.maxLayers ?? 5,
    });
    this.eventLights = new EventLightPool(recipe, { maxLights: opts.maxEventLights ?? 4 });
    this.group = null;
    this.layerBatches = null;
    this._time = 0;
    this._a11y = opts.a11y || this.pool._emptyA11y;
    this._textures = opts.textures || {};
    this._initGpu = false;
    this._disposed = false;
    // Quiet settled flight: after first empty GPU publish, skip event-light + layer
    // batch clear/commit/uniform writes until activeCount > 0 again.
    this._quietEmpty = false;
    this._nozzleScratch = { x: 0, y: 0, z: 0 };
    this._emptyOpts = Object.freeze({ boost: 0, a11y: null });
    this._qualityTier = 'high';
    this._batching = false;

    if (THREE) {
      this._initThree(THREE, opts);
      if (opts.scene) this.bindDynamicBuffers(opts.scene);
    }
  }

  /**
   * Active segmented geometry vertex/index counts for tests.
   */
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
          `plume-quality-tier:${t}`,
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
    this.group.name = `plume-system:${this.recipe.id}`;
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

    const maxPerLayer = this.pool.maxSockets;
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
        name: `plume:${this.recipe.id}:${role}`,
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
        flowSpeed: (idn.baseFlow ?? 2.6) * (this.pool._layerScroll[li] / 2.6),
        noiseScale: idn.noiseScale ?? 1.5,
        swirl: idn.swirl ?? 0.45,
        fork: idn.fork ?? 0.4,
        useFlipbook: !!this.pool._layerFlipbook[li],
        flipbookCols: this.pool._layerFlipCols[li],
        flipbookRows: this.pool._layerFlipRows[li],
        flipbookFps: this.pool._layerFlipFps[li],
        coreWhitenessCap: this.recipe.accessibility?.reducedFlash?.coreWhitenessCap ?? 0.35,
        layerRole: LAYER_ROLE_PACK[role] ?? 0,
        distortion: isDistort,
        distortEnabled: isDistort && opts.distortionEnabled !== false,
        distortStrength: opts.distortStrength ?? 0.35,
        minProjectedWidth: role === 'core' ? 0.065 : role === 'inner' ? 0.075 : 0.085,
      });

      if (mat && typeof mat.then === 'function') {
        throw new TypeError('materialFactory returned a Promise — materials must be synchronous');
      }

      bindEnvelopeFromRecipe(mat, this.recipe);

      const capacity = maxPerLayer;
      const tierBuffers = Object.create(null);
      for (let ti = 0; ti < QUALITY_TIERS.length; ti++) {
        const tier = QUALITY_TIERS[ti];
        const segs = resolveSegmentCount(this.recipe, tier);
        const geo = createSegmentedPlumeGeometry(THREE, segs);
        const backing = new THREE.InstancedInterleavedBuffer(
          new Float32Array(capacity * PLUME_INSTANCE_STRIDE),
          PLUME_INSTANCE_STRIDE,
        );
        const instOffset = new THREE.InterleavedBufferAttribute(
          backing, 3, PLUME_OFFSET_OFFSET,
        );
        const instAxis = new THREE.InterleavedBufferAttribute(
          backing, 4, PLUME_AXIS_SCALE_OFFSET,
        );
        const instParams = new THREE.InterleavedBufferAttribute(
          backing, 4, PLUME_PARAMS_OFFSET,
        );
        const instDynamics = new THREE.InterleavedBufferAttribute(
          backing, 4, PLUME_DYNAMICS_OFFSET,
        );
        const instColor = new THREE.InterleavedBufferAttribute(
          backing, 3, PLUME_COLOR_OFFSET,
        );
        const instSpin = new THREE.InterleavedBufferAttribute(
          backing, 2, PLUME_SPIN_OFFSET,
        );
        const instWarmth = new THREE.InterleavedBufferAttribute(
          backing, 1, PLUME_WARMTH_OFFSET,
        );
        geo.setAttribute('instanceOffset', instOffset);
        geo.setAttribute('instanceAxisScale', instAxis);
        geo.setAttribute('instanceParams', instParams);
        geo.setAttribute('instanceDynamics', instDynamics);
        geo.setAttribute('instanceColor', instColor);
        geo.setAttribute('instanceSpin', instSpin);
        geo.setAttribute('instanceWarmth', instWarmth);
        tierBuffers[tier] = {
          geo,
          backing,
          attrs: { instOffset, instAxis, instParams, instDynamics, instColor, instSpin, instWarmth },
          segments: segs,
        };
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
      mesh.name = `plume-layer:${role}`;
      mesh.__sfDriveSlots = new Array(capacity);
      mesh.userData.spacefaceQualityTierGeometries = QUALITY_TIERS.map((tier) => tierBuffers[tier].geo);
      mesh.renderOrder = 20 + li;
      mesh.visible = this.pool._layerEnabled[li] === 1;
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
        get spin() { return plumeColumn(this.attrs.instSpin); },
        get warmth() { return plumeColumn(this.attrs.instWarmth); },
        backing: active.backing,
        attrs: active.attrs,
        tierBuffers,
        capacity,
        writeCount: 0,
        dynamicBufferOwner: null,
      });
    }

    this._initGpu = true;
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
      batch.dynamicBufferOwner = registerDynamicBufferOwner(scene, {
        id: `continuous-plume:${this.recipe.id}:${batch.role}`,
        mesh: batch.mesh,
        attributes: [{ name: 'instances', attribute: batch.backing }],
      });
      if (batch.dynamicBufferOwner) bound++;
    }
    return bound;
  }

  /**
   * Prove each layer batch bound its declared texture id / blend / flipbook flags.
   */
  assertLayerBindings() {
    const failures = [];
    if (!this.layerBatches) return { ok: false, failures: ['no GPU batches'] };
    for (let i = 0; i < this.layerBatches.length; i++) {
      const b = this.layerBatches[i];
      const li = b.layerIndex;
      const ud = b.material.userData || {};
      if (ud.layerRole !== this.pool._layerRole[li]) {
        failures.push(`${b.role}: layerRole mismatch`);
      }
      if (ud.textureId !== this.pool._layerTextureId[li]) {
        failures.push(`${b.role}: textureId ${ud.textureId} != ${this.pool._layerTextureId[li]}`);
      }
      if (ud.blend !== this.pool._layerBlend[li] && b.role !== 'distortion') {
        // distortion forced to alpha
        failures.push(`${b.role}: blend ${ud.blend} != ${this.pool._layerBlend[li]}`);
      }
      const u = b.material.uniforms;
      if (!u || !u.uIntensity) failures.push(`${b.role}: missing uIntensity`);
      else if (Math.abs(u.uIntensity.value - this.pool._layerIntensity[li]) > 1e-4) {
        failures.push(`${b.role}: intensity not bound`);
      }
      if (u.uOpacity && Math.abs(u.uOpacity.value - this.pool._layerOpacity[li]) > 1e-4) {
        failures.push(`${b.role}: opacity not bound`);
      }
      if (u.uSoftEdge && Math.abs(u.uSoftEdge.value - this.pool._layerSoftEdge[li]) > 1e-4) {
        failures.push(`${b.role}: softEdge not bound`);
      }
      if (this.pool._layerFlipbook[li] && u.uUseFlipbook && u.uUseFlipbook.value < 0.5) {
        failures.push(`${b.role}: flipbook not enabled`);
      }
      if (b.role === 'distortion' && !ud.distortionInterface) {
        failures.push('distortion batch missing interface flag');
      }
      if (typeof b.material.then === 'function') {
        failures.push(`${b.role}: material is thenable`);
      }
    }
    return { ok: failures.length === 0, failures };
  }

  /**
   * Begin multi-entity GPU batch (fleet path). Follow with writeEntity + endUpdate.
   */
  beginUpdate(a11y) {
    if (this._disposed) return;
    this._batching = true;
    this._batchA11y = a11y == null ? this._a11y : a11y;
    if (this._batchA11y.qualityTier) this.setQualityTier(this._batchA11y.qualityTier);
    this.pool.clock = this._time;
    this.pool.beginWrite(this._batchA11y);
  }

  /**
   * @param {number} dt
   * @param {number} throttle
   * @param {Array|null} sockets
   * @param {{boost?:number,cruise?:number,reverse?:number,retroOnly?:boolean,brake?:number,speedDrive?:number,mode?:string}|null} opts
   * @param {{plumeDrive:number,boostBlend:number}} driveState
   * @param {number} [socketBudget]
   */
  writeEntity(dt, throttle, sockets, opts, driveState, socketBudget) {
    if (this._disposed || !this._batching) return 0;
    const o = opts == null ? this._emptyOpts : opts;
    return this.pool.writeEntity(
      throttle,
      sockets,
      dt,
      o.boost == null ? 0 : o.boost,
      driveState,
      o,
      socketBudget,
    );
  }

  endUpdate(dt) {
    if (this._disposed) return this.pool._result;
    this._time += dt || 0;
    const a11y = this._batchA11y || this._a11y;
    const result = this.pool.endWrite();
    this._batching = false;
    if (!(result.activeCount > 0) && this._quietEmpty) {
      return result;
    }
    this._commitGpu(result, a11y, null, dt || 0);
    this._quietEmpty = !(result.activeCount > 0);
    return result;
  }

  /**
   * @param {number} dt
   * @param {number} throttle
   * @param {Array|null} sockets
   * @param {{boost?:number,a11y?:object,cruise?:number,reverse?:number,retroOnly?:boolean,brake?:number,speedDrive?:number,mode?:string}|null|undefined} opts
   */
  update(dt, throttle, sockets, opts) {
    if (this._disposed) return this.pool._result;
    this._time += dt || 0;
    const o = opts == null ? this._emptyOpts : opts;
    const boost = o.boost == null ? 0 : o.boost;
    const a11y = o.a11y == null ? this._a11y : o.a11y;
    if (a11y.qualityTier) this.setQualityTier(a11y.qualityTier);
    this.pool.clock = this._time;
    const result = this.pool.update(throttle, sockets, a11y, dt, boost, o);
    // Quiet path: after the first empty publish, skip event-light + layer batch
    // clear/commit/uniform writes. Active writes leave quiet on the spawn frame.
    if (!(result.activeCount > 0) && this._quietEmpty) {
      return result;
    }
    this._commitGpu(result, a11y, sockets, dt || 0);
    this._quietEmpty = !(result.activeCount > 0);
    return result;
  }

  _commitGpu(result, a11y, sockets, dtFold = 0) {
    const sock0 = sockets && sockets.length ? sockets[0] : this.pool._fallbackSocket;
    this._nozzleScratch.x = sock0.x;
    this._nozzleScratch.y = sock0.y;
    this._nozzleScratch.z = sock0.z;
    this.eventLights.beginFrame();
    this.eventLights.writeMain(
      result.drive,
      this._nozzleScratch,
      result.presentation.eventLightScale,
      result.boostBlend,
    );
    this.eventLights.finalize();

    if (this._initGpu && this.layerBatches && !this._disposed) {
      for (let b = 0; b < this.layerBatches.length; b++) {
        const batch = this.layerBatches[b];
        assertDynamicBufferOwnerWritable(batch.dynamicBufferOwner);
        batch.writeCount = 0;
      }

      const n = result.activeCount;
      for (let i = 0; i < n; i++) {
        const s = this.pool.slots[i];
        const batch = this.layerBatches[s.layerIndex];
        if (!batch) continue;
        const w = batch.writeCount;
        if (w >= batch.capacity) continue;
        batch.mesh.__sfDriveSlots[w] = s;
        const p = w * PLUME_INSTANCE_STRIDE;
        const packed = batch.backing.array;
        packed[p + PLUME_OFFSET_OFFSET] = s.offset[0];
        packed[p + PLUME_OFFSET_OFFSET + 1] = s.offset[1];
        packed[p + PLUME_OFFSET_OFFSET + 2] = s.offset[2];
        packed[p + PLUME_AXIS_SCALE_OFFSET] = s.axis[0];
        packed[p + PLUME_AXIS_SCALE_OFFSET + 1] = s.axis[1];
        packed[p + PLUME_AXIS_SCALE_OFFSET + 2] = s.axis[2];
        packed[p + PLUME_AXIS_SCALE_OFFSET + 3] = s.length;
        packed[p + PLUME_PARAMS_OFFSET] = s.width;
        packed[p + PLUME_PARAMS_OFFSET + 1] = s.throttle;
        packed[p + PLUME_PARAMS_OFFSET + 2] = s.phase;
        packed[p + PLUME_PARAMS_OFFSET + 3] = s.boostBlend ?? 0;
        packed[p + PLUME_DYNAMICS_OFFSET] = s.flowSpeed ?? 1;
        packed[p + PLUME_DYNAMICS_OFFSET + 1] = s.turbulence ?? 0.5;
        packed[p + PLUME_DYNAMICS_OFFSET + 2] = s.coreSheath ?? 0.8;
        packed[p + PLUME_DYNAMICS_OFFSET + 3] = s.dissipation ?? 1;
        packed[p + PLUME_COLOR_OFFSET] = s.color[0];
        packed[p + PLUME_COLOR_OFFSET + 1] = s.color[1];
        packed[p + PLUME_COLOR_OFFSET + 2] = s.color[2];
        packed[p + PLUME_SPIN_OFFSET] = s.spinAmp || 0;
        packed[p + PLUME_SPIN_OFFSET + 1] = s.spinPhase || 0;
        packed[p + PLUME_WARMTH_OFFSET] = s.warmth || 0;
        batch.writeCount = w + 1;
      }

      const sample = result.sample;
      const shared = this._driveUniforms;
      shared.uTime.value = this._time;
      // Integrate, rather than rescaling time when spooling. Wrap on a whole
      // period to keep crease precision through long sessions.
      shared.uFoldTime.value += dtFold * foldClockRate(result.drive, result.boostBlend, a11y.reducedMotion);
      if (shared.uFoldTime.value > 4096) shared.uFoldTime.value -= 4096;
      shared.uTurbulence.value = sample.turbulence;
      shared.uCoreSheath.value = sample.coreSheathBalance;
      shared.uDissipation.value = sample.dissipation;
      shared.uBoostBlend.value = result.boostBlend;
      shared.uReducedMotion.value = a11y.reducedMotion ? 1 : 0;
      shared.uReducedFlash.value = a11y.reducedFlash ? 1 : 0;
      const reducedFlash = a11y.reducedFlash ? this.recipe.accessibility?.reducedFlash : null;
      const reducedMotion = a11y.reducedMotion ? this.recipe.accessibility?.reducedMotion : null;
      const intensityScale = result.presentation.intensityScale;
      const softBoost = result.presentation.softEdgeBoost;
      for (let b = 0; b < this.layerBatches.length; b++) {
        const batch = this.layerBatches[b];
        if (batch.dynamicBufferOwner) {
          // Writes are a dense prefix. Publish it once, including when a family shrinks.
          if (batch.writeCount) markDynamicBufferItems(batch.dynamicBufferOwner, 0, 0, batch.writeCount);
          commitDynamicBufferOwner(batch.dynamicBufferOwner, batch.writeCount);
        } else {
          if (batch.writeCount) batch.backing.needsUpdate = true;
          batch.mesh.count = batch.writeCount;
        }
        batch.mesh.visible = batch.writeCount > 0 && this.pool._layerEnabled[batch.layerIndex] === 1;

        const li = batch.layerIndex;
        const u = batch.material?.uniforms;
        if (!u) continue;
        if (u.uFlowSpeed) u.uFlowSpeed.value = sample.flowSpeed * (this.pool._layerScroll[li] / 2.4);
        if (u.uSoftEdge) u.uSoftEdge.value = this.pool._layerSoftEdge[li] + softBoost;
        if (u.uIntensity) u.uIntensity.value = batch.baseIntensity * intensityScale
          * (reducedFlash?.roleIntensityGain?.[batch.role] ?? 1)
          * (reducedMotion?.roleIntensityGain?.[batch.role] ?? 1);
        if (u.uOpacity) u.uOpacity.value = Math.min(1,
          this.pool._layerOpacity[li] * (reducedMotion?.roleOpacityGain?.[batch.role] ?? 1));
        if (u.uDistortEnabled) u.uDistortEnabled.value = batch.role === 'distortion' && !a11y.reducedMotion ? 1 : 0;
      }
      // Idle floor keeps a restrained core/nozzle signature when recipe.throttle.idle > 0.
      const idleFloor = this.recipe.throttle?.idle || 0;
      this.group.visible = n > 0 && (result.drive > 0.01 || idleFloor > 0 || result.entityWrites > 0);
    }
  }

  /** Clear sim state; keep GPU resources. Idempotent. */
  reset() {
    this._quietEmpty = false;
    this.pool.resetDrive();
    this.pool.beginFrame();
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
    this._initGpu = false;
  }

  /** Effective radiance for tests (single intensity path). */
  sampleRadiance(role, throttle, a11y = {}) {
    const li = this.pool._findLayerIndex(role);
    if (li < 0) return 0;
    const sample = this.pool._scratchSample;
    sampleThrottleInto(this.recipe, throttle, a11y, sample);
    // Temporarily resolve a11y for intensityScale
    resolveAccessibilityPresentationInto(
      this.recipe,
      a11y,
      this.pool._presentation,
      this.pool._a11yTables,
    );
    return computeLayerRadiance(
      this.pool._layerIntensity[li],
      this.pool._presentation.intensityScale,
      sample.effectiveDrive,
      !!a11y.reducedFlash,
    );
  }
}

export { ROLE_ORDER };
