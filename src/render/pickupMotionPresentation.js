// SpaceFace — Pickup 3D tumbling and magnetic scoop vortex presentation.
//
// Solves flat, sterile pickup behavior:
//   1. 3D Tumbling Dynamics: Ore gems, credit chips, and freight canisters tumble across multiple
//      axes with natural buoyant zero-G angular momentum.
//   2. Magnetic Tractor Vortex: When pulled toward the ship's cargo bay, pickups accelerate their
//      tumble and spiral inward in a magnetic funnel, compressing into the intake scoop.
//   3. Transponder Warning Strobes: Rhythmic aviation-grade double-flash sequences on chits and
//      canisters, carried as a scale ping on the body (materials are shared — a kick reads as the
//      beacon discharge hitting the hull).
//   4. Intake response: inside the last stretch the spin SETTLES, the body turns to face the
//      scoop and is drawn in lengthwise. Collection is the object arriving — a thing the player
//      chased, turning and going in — not a reward firework thrown around where it used to be.
//   5. Eject Materialize: pickups calved out of rocks and wrecks pop in with a fast overshoot
//      scale ramp — an ejection, not a pop-in.
//
// PURE RENDER-ONLY PRESENTATION: Never modifies physical collection radii or sim cargo quantities.
// Nothing here writes to the entity, creates a pickup or adds a body; it only poses the mesh the
// cargo system already owns. Cosmetic debris (src/render/vfx/fragmentFamilies.js) is a different
// class of matter entirely and is never collectible.

import { presentationTableDrawWu } from './worldFrame.js';
import { worthReadFor } from './pickupWorthRead.js';
import { createPoseOffsetRecord } from './instanceLayer/poseOffsets.js';
import { hash32 } from '../core/rng.js';
import { displayedPlayerLine } from '../core/inputCapture.js';
import { isPowerChargeEntity, isSmallMagnetPickup, SMALL_PICKUP_MAGNET_RANGE_WU } from '../core/pickupKind.js';
import { readPresentedPose } from './presentedFrameRecord.js';

/** Largest pitch/roll of a Swarm drop cartridge; its lens stays toward the camera. */
export const SWARM_DROP_WOBBLE_RAD = 0.3;

function hashId(id) {
  return hash32(String(id || ''));
}

// --- Tractor-beam gravimetric vortex: pure math ---------------------------------------------
// The vortex is a presentation-only spiral layered on the pickup mesh; the sim's magnet pull
// (src/systems/mining.js) owns the real motion. These helpers are exported for the VFX funnel
// stream and for focused tests.

export const TRACTOR_MAGNET_RANGE_WU = 350;   // magnet attractor presentation range
export const TRACTOR_VORTEX_RANGE_WU = 200;   // fallback spiral radius before a table stamp exists
export const TRACTOR_VORTEX_MAX_RADIUS_WU = 6.0;

// Only automatic scoops turn toward the pilot. A course offer is too large for
// magnet drift but still collected on an XZ flyby. Freight stays on its own body.
export function autoPickupHoming(entity, simTime, state = null) {
  if (!entity || entity.alive === false || (entity.type && entity.type !== 'pickup')) return false;
  const d = entity.data;
  if (entity.masslineLatched || entity.latched || entity.tethered) return false;
  if (d && (d.anchored || d.masslineLatched || d.latched || d.tethered
    || d.physicalCustodyOnly || d.requiresLine || d.largeCanister
    || d.kind === 'cargo' || d.freightCustodyPod || d.switchyardCarId || d.tetherPayload || d.claimedCargo
    || d.npcMiningSource || d.heistFacilityRole === 'cargo_capsule'
    || simTime < d.pickupEmbargoUntil || simTime < d.pickupAcceptanceRetryAt
    || (d.combatLoot && simTime < d.homeAt))) return false;
  const line = state && displayedPlayerLine(state);
  if (line?.targetId != null && line.targetId === entity.id) {
    const generation = line.targetGeneration ?? state.combat?.attachments?.byId?.[line.attachmentId]?.targetGeneration;
    if (generation == null || generation === entity.occupantGeneration) return false;
  }
  return !entity.type || d?.swarmDrop === true || (isSmallMagnetPickup(entity) && !isPowerChargeEntity(entity));
}

// World-space offset shared by the model and its trail. Finish at the mining
// scoop boundary (ship + 14 WU + pickup), before the simulation retires it.
export function pickupAttractionLift(entity, player, simTime, distanceXZ,
  startY = entity?.pos?.y || 0, targetY = player?.pos?.y || 0, state = null) {
  if (startY === targetY || !player || !autoPickupHoming(entity, simTime, state)) return 0;
  const contact = (player.radius || 6) + 14 + (entity.radius || 0);
  const range = Math.max(contact + 1, entity.data?.combatLoot ? TRACTOR_VORTEX_RANGE_WU : SMALL_PICKUP_MAGNET_RANGE_WU);
  if (distanceXZ >= range) return 0;
  if (distanceXZ <= contact) return targetY - startY;
  const t = (range - distanceXZ) / (range - contact);
  return (targetY - startY) * t * t * (3 - 2 * t);
}

/** Spiral visuals follow the live table draw radius. The sim magnet range stays put. */
export function spiralVisualRangeWu(tableDrawWu) {
  const table = Number(tableDrawWu);
  if (!Number.isFinite(table) || table <= 0) return TRACTOR_VORTEX_RANGE_WU;
  return table;
}

/** True when a spiral mote sits inside the live table draw disc. */
export function spiralMoteWithinDraw(dx, dz, tableDrawWu) {
  const limit = spiralVisualRangeWu(tableDrawWu);
  const x = Number(dx) || 0;
  const z = Number(dz) || 0;
  return (x * x + z * z) <= limit * limit;
}
export const TRACTOR_MAGNETIZED_MIN_PULL = 0.1;

/** Pull factor in [0, 1): 0 at/ beyond magnet range, →1 at the scoop. NaN-safe. */
export function resolveTractorPullFactor(distanceWu) {
  const d = Number(distanceWu);
  if (!Number.isFinite(d) || d >= TRACTOR_MAGNET_RANGE_WU) return 0;
  return Math.max(0, 1 - d / TRACTOR_MAGNET_RANGE_WU);
}

export function isTractorMagnetized(pullFactor) {
  return pullFactor > TRACTOR_MAGNETIZED_MIN_PULL;
}

/** Angular rate (rad/s) of the vortex spiral: spins faster as the pull hardens. */
export function resolveTractorVortexRate(pullFactor) {
  const p = Number.isFinite(pullFactor) ? Math.min(1, Math.max(0, pullFactor)) : 0;
  return 8.0 + p * 12.0;
}

/**
 * Spiral offset for a pickup at `distanceWu` with accumulated `vortexAngle` (rad).
 * Writes { radius, x, z } into `out` (allocated when omitted). Radius collapses both at the
 * scoop (drop compresses into the intake) and at the vortex boundary (smooth onset).
 */
export function resolveTractorVortex(distanceWu, vortexAngle, out = null, rangeWu = TRACTOR_VORTEX_RANGE_WU) {
  const rec = out || { radius: 0, x: 0, z: 0 };
  const limit = spiralVisualRangeWu(rangeWu);
  const d = Number(distanceWu);
  if (!Number.isFinite(d) || d >= limit) {
    rec.radius = 0;
    rec.x = 0;
    rec.z = 0;
    return rec;
  }
  const pull = resolveTractorPullFactor(d);
  const a = Number.isFinite(vortexAngle) ? vortexAngle : 0;
  const radius = Math.min(d * 0.15, TRACTOR_VORTEX_MAX_RADIUS_WU * (1 - pull));
  rec.radius = radius;
  rec.x = Math.cos(a) * radius;
  rec.z = Math.sin(a) * radius;
  return rec;
}

/** Cargo-bay compression: 1 outside 25 wu, easing to 0.15 at the scoop mouth. */
export function resolveTractorScaleTarget(distanceWu) {
  const d = Number(distanceWu);
  if (!Number.isFinite(d) || d >= 25) return 1.0;
  return Math.max(0.15, d / 25.0);
}

// --- Intake: the last stretch ----------------------------------------------------------------
// Collection is a thing arriving, not a reward going off. The magnet grabs the drop and spins it
// up; then, inside the intake range, the spin SETTLES, the body turns to face the scoop, and it is
// drawn in lengthwise. That sequence — grab, spiral, align, swallow — is the whole feedback, and
// it is carried by the actual object the player was chasing, so nothing radial has to be invented.

export const TRACTOR_INTAKE_RANGE_WU = 28;   // alignment begins here
export const TRACTOR_INTAKE_MOUTH_WU = 6;    // fully aligned by here

/** Smoothstep. */
function ease(x) {
  const t = x < 0 ? 0 : (x > 1 ? 1 : x);
  return t * t * (3 - 2 * t);
}

/**
 * How much the intake owns the pose, 0..1. 0 outside the intake range (free tumble), 1 at the
 * scoop mouth (fully aligned on the approach axis). NaN-safe.
 */
export function resolveIntakeAlignment(distanceWu) {
  const d = Number(distanceWu);
  if (!Number.isFinite(d) || d >= TRACTOR_INTAKE_RANGE_WU) return 0;
  const span = TRACTOR_INTAKE_RANGE_WU - TRACTOR_INTAKE_MOUTH_WU;
  return ease((TRACTOR_INTAKE_RANGE_WU - d) / span);
}

/**
 * Anisotropic intake response: squeezed across the throat, drawn out along the approach.
 * Writes { transverse, along } multipliers into `out`.
 */
export function resolveIntakeStretch(alignment, out = null) {
  const rec = out || { transverse: 1, along: 1 };
  const a = Number.isFinite(alignment) ? Math.min(1, Math.max(0, alignment)) : 0;
  rec.transverse = 1 - 0.28 * a;
  rec.along = 1 + 0.42 * a;
  return rec;
}

/**
 * Yaw that points the body's local +Z at the collector, for a mesh whose Euler is applied XYZ.
 * `dx`/`dz` run from the drop toward the collector.
 */
export function resolveIntakeYaw(dx, dz) {
  return Math.PI / 2 - Math.atan2(Number(dz) || 0, Number(dx) || 0);
}

/** Shortest-arc blend between two angles; keeps the turn from unwinding the long way round. */
function blendAngle(from, to, weight) {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return from + delta * weight;
}

/**
 * Deterministic ambient funnel-mote stream phase for VFX: `cycle` runs 0 (drop rim) → 1 (scoop)
 * on a ~0.7 s loop keyed to sim time, `angle` precesses so motes describe the funnel wall.
 * Pure function of (seed, simTime) — safe for tests, no Math.random in the hot path.
 */
export function resolveFunnelMoteStream(seed, simTime, out = null) {
  const rec = out || { cycle: 0, angle: 0 };
  const h = hashId(seed);
  const phase = ((h & 0xffff) / 0xffff);
  const t = Number.isFinite(simTime) ? simTime : 0;
  rec.cycle = (t * 1.4 + phase) % 1;
  rec.angle = phase * Math.PI * 2 + t * (3.0 + (((h >>> 16) & 0xff) / 255) * 4.0);
  return rec;
}

// --- Collectible beacon ring ---------------------------------------------------------------------------------
// The "this one is takeable" signal. Every commodity drop carries a thin luminous band that
// precesses slowly and kicks on the transponder's double-flash beat — a rock, a wreck and a tow
// crate answer no light that way, so the ring is the visible difference between cargo and
// scenery at flight-camera range, where the 3.5% body ping and the tumble read as nothing.
// Presentation-only: the ring owns no sim state and poses no body.

export function pickupMotionTarget(mesh) {
  return (mesh?.userData && mesh.userData.gem) || (mesh?.children && mesh.children[0]) || mesh;
}

// Keep authored dimensions across tracker resets and pooled mesh reuse.
const authoredScales = new WeakMap();

export function createPickupMotionTracker() {
  const pickupStates = new Map();
  const source = { x: 0, y: 0, z: 0, rot: 0 };
  const destination = { x: 0, y: 0, z: 0, rot: 0 };
  const vortexScratch = { radius: 0, x: 0, z: 0 };
  const stretchScratch = { transverse: 1, along: 1 };
  const haloPoseScratch = { spinX: 0, spinY: 0, kick: 0, glow: 0.55 };
  let busSubscribers = [];
  let lastSimTime = 0;

  function getState(pickupId, generation) {
    let rec = pickupStates.get(pickupId);
    if (!rec || (generation != null && rec.generation != null && generation !== rec.generation)) {
      const h = hashId(pickupId);
      const phase = ((h & 0xff) / 255) * Math.PI * 2;
      const spinSpeed = 1.4 + (((h >> 8) & 0xff) / 255) * 1.8;
      const pitchSpin = 0.8 + (((h >> 16) & 0xff) / 255) * 1.2;
      const rollSpin = 0.5 + (((h >> 24) & 0x7f) / 127) * 0.9;

      rec = {
        generation,
        phase,
        spinSpeed,
        pitchSpin,
        rollSpin,
        rotX: phase,
        rotY: phase * 0.5,
        rotZ: phase * 0.3,
        vortexAngle: phase,
        scaleRatio: 1.0,
        materializeT0: -1,
        pose: createPoseOffsetRecord(),
      };
      pickupStates.set(pickupId, rec);
    }
    if (generation != null && rec.generation == null) rec.generation = generation;
    return rec;
  }

  // Fresh drop: pickups ejected from rocks/wrecks pop in with an overshoot ramp — reads as
  // ejection, not pop-in.
  function onSpawned(payload) {
    const entity = payload && payload.entity;
    const id = payload && payload.id != null ? payload.id : (entity && entity.id);
    const type = (payload && payload.type) || (entity && entity.type);
    if (id == null || type !== 'pickup') return;
    const rec = getState(id, entity?.occupantGeneration);
    rec.materializeT0 = lastSimTime;
    rec.scaleRatio = 1;
  }

  function bindEvents(bus) {
    if (!bus || typeof bus.on !== 'function') return;
    busSubscribers.push(bus.on('entity:spawned', onSpawned, { presentation: true }));
  }

  function unbindEvents() {
    for (const unsub of busSubscribers) {
      if (typeof unsub === 'function') unsub();
    }
    busSubscribers = [];
    pickupStates.clear();
  }

  function updatePickupMotion(entity, mesh, simTime, frameDt, playerEntity, options = {}, state = null) {
    if (!entity || !mesh) return;
    const animDt = Math.max(0, frameDt); // the WorldFrame dt: 0 while the world is held
    // The renderer passes reducedMotion; retain motionReduce for existing direct callers.
    const reducedMotion = typeof options.reducedMotion === 'boolean'
      ? options.reducedMotion : options.motionReduce === true;
    const reducedFlash = typeof options.reducedFlash === 'boolean'
      ? options.reducedFlash : options.flashReduce === true;
    if (mesh.userData) mesh.userData.pickupFlashReduced = reducedFlash;
    if (mesh.userData?.pickupVisual === 'swarm_drop') {
      mesh.userData.swarmDropMotionReduced = reducedMotion;
    }
    lastSimTime = simTime;
    // The shell, end collars and placard are siblings. A counter gun's steel
    // and lenses are likewise fixed to the same seat, never a tumbling gem.
    if (mesh.userData?.visualLanguage === 'sealed-cargo-canister'
        || mesh.userData?.visualLanguage === 'swarm-shop-gun') return;
    const rec = getState(entity.id, entity.occupantGeneration);
    rec.animTime = rec.animTime == null ? (Number.isFinite(simTime) ? simTime : 0) : (rec.animTime + animDt);

    // Check distance to player for tractor beam suction vortex
    let isMagnetized = false;
    let distToPlayer = 9999;
    let pullFactor = 0;
    let approachYaw = 0;

    let lift = 0;
    const homing = playerEntity?.pos && entity.pos && autoPickupHoming(entity, simTime, state);
    if (homing) {
      const from = state ? readPresentedPose(entity, state, source) : entity.pos;
      const to = state ? readPresentedPose(playerEntity, state, destination) : playerEntity.pos;
      const dx = to.x - from.x;
      const dz = to.z - from.z;
      distToPlayer = Math.hypot(dx, dz);
      lift = pickupAttractionLift(entity, playerEntity, simTime, distToPlayer, from.y || 0, to.y || 0);
      approachYaw = resolveIntakeYaw(dx, dz);

      pullFactor = resolveTractorPullFactor(distToPlayer);
      isMagnetized = isTractorMagnetized(pullFactor);
    }

    // The intake takes over the pose in the last stretch: the tumble settles instead of spinning
    // ever faster into the hull, so the player sees the object turn and go in rather than vanish.
    const alignment = resolveIntakeAlignment(distToPlayer);

    // Dynamic tumble acceleration under tractor pull, released again as the intake claims it.
    const tumbleMultiplier = isMagnetized ? (1.0 + pullFactor * 3.5 * (1 - alignment)) : 1.0;
    if (!reducedMotion) {
      rec.rotX += rec.pitchSpin * tumbleMultiplier * animDt;
      rec.rotY += rec.spinSpeed * tumbleMultiplier * animDt;
      rec.rotZ += rec.rollSpin * tumbleMultiplier * animDt;
    }

    // Magnetic spiral vortex offset
    let vortexOffsetX = 0;
    let vortexOffsetZ = 0;
    const spiralLimit = spiralVisualRangeWu(presentationTableDrawWu());
    if (!reducedMotion && isMagnetized && distToPlayer < spiralLimit) {
      rec.vortexAngle += animDt * resolveTractorVortexRate(pullFactor);
      const vortex = resolveTractorVortex(distToPlayer, rec.vortexAngle, vortexScratch, spiralLimit);
      vortexOffsetX = vortex.x;
      vortexOffsetZ = vortex.z;
    }

    // Snapping scale compression into cargo bay
    const targetScale = resolveTractorScaleTarget(distToPlayer);
    if (!homing) rec.scaleRatio = 1;
    else rec.scaleRatio += (targetScale - rec.scaleRatio) * (1 - Math.exp(-12.0 * animDt));

    // Vertical zero-G levitation bobbing
    const bob = reducedMotion ? 0 : Math.sin(rec.animTime * 2.2 + rec.phase) * (isMagnetized ? 0.15 : 0.45);

    // Sample the pose for the mesh root or child group.
    const targetObj = pickupMotionTarget(mesh);
    const pose = rec.pose;
    pose.positionValid = true;
    pose.yawValid = true;
    pose.scaleValid = false;

    // Applied pose. The accumulators keep running underneath, so if the pull is broken the drop
    // picks its own tumble back up instead of staying frozen in the intake attitude.
    // A Swarm drop carries its lit lens on the top face, so it wobbles instead of tumbling end over
    // end: the top-down camera always finds the core (and reduced motion freezes it lens-up).
    const lensUp = mesh.userData?.pickupVisual === 'swarm_drop';
    const pitch = lensUp ? Math.sin(rec.rotX) * SWARM_DROP_WOBBLE_RAD : rec.rotX;
    const roll = lensUp ? Math.sin(rec.rotZ) * SWARM_DROP_WOBBLE_RAD : rec.rotZ;
    pose.rx = pitch * (1 - alignment);
    pose.ry = alignment > 0 ? blendAngle(rec.rotY, approachYaw, alignment) : rec.rotY;
    pose.rz = roll * (1 - alignment);
    pose.x = vortexOffsetX;
    pose.y = bob + lift / (mesh.scale?.y || 1);
    pose.z = vortexOffsetZ;

    // Transponder strobe: aviation-grade double-flash carried as a scale ping (two sharp kicks
    // ~150ms apart per cycle, phased per drop). Deterministic, zero-allocation.
    let strobe = 0;
    const cyc = (rec.animTime * 0.62 + rec.phase / (Math.PI * 2)) % 1;
    if (cyc < 0.10) strobe = Math.exp(-cyc * 60);
    else if (cyc > 0.14 && cyc < 0.24) strobe = Math.exp(-(cyc - 0.14) * 60) * 0.7;
    if (reducedMotion) strobe *= 0.5;
    if (reducedFlash) strobe = 0;
    // FB-075: a volatile lot's hazard ping kicks hotter — the warning survives the chase camera.
    // A dead-dropped cache stays dark on purpose (ev_smuggler_dumps_cache): no strobe, no ring.
    const unlitDrop = entity.data && entity.data.unlitDrop === true;
    const strobeGain = unlitDrop ? 0
      : (entity.data && (entity.data.volatileClass || entity.data.volatileLamp))
        ? 0.058 : 0.035;

    // Eject materialize: overshoot ramp on arrival.
    let matMul = 1;
    if (rec.materializeT0 >= 0) {
      const k = (simTime - rec.materializeT0) / 0.35;
      if (k >= 1) {
        rec.materializeT0 = -1;
      } else {
        const e = 1 - Math.pow(1 - k, 3);
        matMul = (0.25 + 0.75 * e) * (1 + Math.sin(k * Math.PI) * 0.15);
      }
    }

    const scale = targetObj.scale;
    const s = rec.scaleRatio * matMul * (1 + strobe * strobeGain);
    if (scale && typeof scale.set === 'function') {
      let base = authoredScales.get(targetObj);
      if (!base) {
        base = { x: scale.x ?? 1, y: scale.y ?? 1, z: scale.z ?? 1 };
        authoredScales.set(targetObj, base);
      }
      if (alignment > 0) {
        // Squeezed across the throat and drawn out along the approach: the body is being taken
        // in, not shrunk in place. Local +Z is the approach axis once the yaw blend has landed.
        const stretch = resolveIntakeStretch(alignment, stretchScratch);
        pose.sx = s * stretch.transverse; pose.sy = s * stretch.transverse; pose.sz = s * stretch.along;
      } else {
        pose.sx = s; pose.sy = s; pose.sz = s;
      }
      pose.sx *= base.x; pose.sy *= base.y; pose.sz *= base.z;
      pose.scaleValid = true;
    } else if (scale && typeof scale.setScalar === 'function') {
      // Scalar-only mock/lite rigs lose the intake stretch but keep the compression + ping.
      pose.sx = s; pose.sy = s; pose.sz = s; pose.scaleValid = true;
    }

    // CX-093: no drawn rims, rings, or orbiting halos on pickups — material light on the body
    // carries the read. If a legacy fixture ever attaches pickupHalo/worthBand, keep it hidden.
    const halo = mesh.userData && mesh.userData.pickupHalo;
    if (halo) {
      halo.visible = false;
      const mat = halo.material;
      if (mat && 'opacity' in mat) mat.opacity = 0;
    }
    const band = mesh.userData && mesh.userData.worthBand;
    if (band) {
      band.visible = false;
      const bandMat = band.material;
      if (bandMat && 'opacity' in bandMat) bandMat.opacity = 0;
    }
    return pose;
  }

  function prune(activeEntityIds) {
    if (!activeEntityIds || typeof activeEntityIds.has !== 'function') return;
    for (const id of pickupStates.keys()) {
      if (!activeEntityIds.has(id)) {
        pickupStates.delete(id);
      }
    }
  }

  return {
    bindEvents,
    unbindEvents,
    updatePickupMotion,
    prune,
  };
}

export const globalPickupMotion = createPickupMotionTracker();
