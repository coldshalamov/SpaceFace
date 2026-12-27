// SpaceFace — Projectile and ordnance motion presentation system.
//
// Solves visual stiffness in guided missiles and heavy torpedoes:
//   1. Guided Missile Attitude Hunting: High-frequency attitude correction oscillation
//      simulates rapid RCS gimbaling as missiles track targets in 3D.
//   2. Torpedo Heavy Warhead Arming Pulse: As torpedoes accelerate away from the tube,
//      their warhead containment field pulses with an accelerating blackbody strobe.
//   3. Helical Corkscrew Vapor Trails: Deterministic spiral offsets for smoke wakes.
//   4. Launch Stretch: ordnance kicks out of the tube — a squash-stretch along the bolt axis
//      that settles over ~0.3s, so a launch reads as a shot, not a spawn.
//   5. Propellant Fizzle: as ttl runs out the round burns down and shrinks away instead of
//      blinking out of existence mid-flight.
//
// PURE PRESENTATION LAYER: No simulation mutation, determinism-safe, zero allocations.

import { createPoseOffsetRecord } from './instanceLayer/poseOffsets.js';

export function createProjectileMotionTracker() {
  function updateProjectileMotion(entity, mesh, simTime, frameDt, a11y = {}) {
    if (!entity || !mesh) return;
    const reducedMotion = a11y && a11y.reducedMotion === true;
    const reducedFlash = a11y && a11y.reducedFlash === true;
    const data = entity.data || {};
    const weaponId = String(data.weaponId || '').toLowerCase();
    const isMissile = data.kind === 'missile' || weaponId.includes('missile');
    const isTorpedo = weaponId.includes('torpedo');

    if (!isMissile && !isTorpedo) return;

    const entIdNum = Number(entity.id) || 1;
    const motionData = mesh.userData || (mesh.userData = {});
    if (motionData.projPose && (motionData.projOwner !== entity.id
      || motionData.projGeneration !== entity.occupantGeneration)) releaseMesh(mesh);
    motionData.projOwner = entity.id;
    motionData.projGeneration = entity.occupantGeneration;
    const pose = motionData.projPose || (motionData.projPose = createPoseOffsetRecord());
    pose.scaleValid = false;

    // Birth time: prefer a real spawn stamp, else the first frame this mesh was presented.
    // `entity.spawnTime` was never written by the sim — without the mesh-side stamp the
    // torpedo's "accelerating" strobe stayed pinned at its launch cadence forever.
    let bornAt = entity.spawnTime;
    if (!Number.isFinite(bornAt)) bornAt = data.spawnedAt;
    if (!Number.isFinite(bornAt)) {
      if (mesh.userData && !Number.isFinite(mesh.userData.projBornAt)) {
        mesh.userData.projBornAt = simTime;
      }
      bornAt = mesh.userData && Number.isFinite(mesh.userData.projBornAt)
        ? mesh.userData.projBornAt : simTime;
    }
    const age = Math.max(0, simTime - bornAt);

    // 1. Guided missile attitude hunting (RCS pulse oscillation). The snapshot pose writer
    // updates root yaw only, so apply pitch/roll from the authored base rather than adding a
    // new offset to the previous frame's offset.
    if (!Number.isFinite(motionData.projBasePitch)) {
      motionData.projBasePitch = mesh.rotation.x;
      motionData.projBaseRoll = mesh.rotation.z;
    } else {
      // Respect a later owner that explicitly changes either component (including a recycled
      // mesh reset) instead of mistaking the last applied wobble for the new authored base.
      if (mesh.rotation.x !== motionData.projLastPitch) motionData.projBasePitch = mesh.rotation.x;
      if (mesh.rotation.z !== motionData.projLastRoll) motionData.projBaseRoll = mesh.rotation.z;
    }
    if (!reducedMotion) {
      const wobbleFreq = 26.0;
      const phase = (entIdNum * 13.37) + simTime * wobbleFreq;
      // High-frequency attitude micro-oscillation in roll/pitch
      const wobbleRoll = Math.sin(phase) * 0.14;
      const wobblePitch = Math.cos(phase * 0.85) * 0.08;
      pose.rz = motionData.projBaseRoll + wobbleRoll;
      pose.rx = motionData.projBasePitch + wobblePitch;
    } else {
      pose.rx = motionData.projBasePitch;
      pose.rz = motionData.projBaseRoll;
    }
    // The model points along +X. Apply elevation around its local Z
    // before the snapshot yaw, including when cosmetic wobble is off.
    // Keep the same rotation order as the missile levels out.
    const velocity = entity.vel;
    if (velocity?.y || pose.rotationOrder) {
      if (!pose.rotationOrder) motionData.projBaseOrder = mesh.rotation.order;
      pose.rotationOrder = 'YZX';
      if (velocity?.y) pose.rz += Math.atan2(velocity.y, Math.hypot(velocity.x || 0, velocity.z || 0));
    }
    motionData.projLastPitch = pose.rx;
    motionData.projLastRoll = pose.rz;

    // 2. Torpedo warhead arming heartbeat strobe
    if (isTorpedo) {
      const warhead = (mesh.userData && mesh.userData.warhead)
        || mesh.getObjectByName('ProjectileMissileWarhead');
      if (warhead && warhead.material && warhead.material.emissive) {
        // Frequency accelerates as the torpedo flies: 2 Hz off the tube to 9 Hz by 7/3 s, then
        // holds. The phase must be the integral of that rate over THIS shot's flight. Multiplying
        // the absolute world clock by an instantaneous rate (the old form) let the session clock
        // set the cadence: a torpedo fired after the first minute already pulsed far above its
        // arming rate, and the launch frame landed at an arbitrary point of the cycle. A phase
        // built from flight time alone also stays continuous across a rebase or replay, where
        // simTime leaps but the shot's own age does not.
        const flightTime = age;
        const rampSeconds = 7.0 / 3.0;
        const ramp = Math.min(flightTime, rampSeconds);
        const pulseCycles = 2.0 * ramp + 1.5 * ramp * ramp
          + 9.0 * Math.max(0, flightTime - rampSeconds);
        // Reduced flash must not be handed a 2-9 Hz strobe. The arming state stays LEGIBLE - the
        // warhead still runs hot and still brightens as it arms - it simply stops blinking, which
        // is the whole point of the profile. Reduced motion keeps the beat: it is a state tell,
        // not decorative movement.
        const pulse = reducedFlash
          ? 0.35 + 0.25 * Math.min(1, flightTime * 0.5)
          : Math.pow(Math.max(0, Math.sin(pulseCycles * Math.PI * 2)), 5.0);

        if (!reducedFlash && pulse > 0.6) {
          warhead.material.emissive.set('#fff2a0');
          warhead.material.emissiveIntensity = 2.5 + pulse * 2.5;
        } else {
          warhead.material.emissive.set('#ff3300');
          warhead.material.emissiveIntensity = 0.4 + pulse * 1.6;
        }
      }
    }

    // 4/5. Launch stretch + propellant fizzle on the mesh ROOT scale. Root scale is
    // set-once-at-build (geometry children carry the real proportions), so the tracker owns it
    // multiplicatively off a lazily captured base — absolute application, no drift.
    let scaleMulX = 1;
    let scaleMulT = 1; // transverse (y/z)
    if (age < 0.28) {
      const kick = Math.exp(-age * 9.0);
      scaleMulX *= 1 + 0.45 * kick;
      scaleMulT *= 1 - 0.16 * kick;
    }
    const ttl = Number.isFinite(entity.ttl) ? entity.ttl : Infinity;
    if (ttl < 0.35) {
      const f = Math.max(0.05, ttl / 0.35);
      scaleMulX *= f;
      scaleMulT *= f;
    }
    if (mesh.scale && mesh.userData
        && (scaleMulX !== 1 || scaleMulT !== 1 || mesh.userData.projScaleDirty)) {
      if (!Number.isFinite(mesh.userData.projBaseScaleX)) {
        mesh.userData.projBaseScaleX = Number.isFinite(mesh.scale.x) ? mesh.scale.x : 1;
        mesh.userData.projBaseScaleY = Number.isFinite(mesh.scale.y) ? mesh.scale.y : 1;
        mesh.userData.projBaseScaleZ = Number.isFinite(mesh.scale.z) ? mesh.scale.z : 1;
      }
      pose.sx = mesh.userData.projBaseScaleX * scaleMulX;
      pose.sy = mesh.userData.projBaseScaleY * scaleMulT;
      pose.sz = mesh.userData.projBaseScaleZ * scaleMulT;
      pose.scaleValid = true;
      mesh.userData.projScaleDirty = (scaleMulX !== 1 || scaleMulT !== 1);
    }
    return pose;
  }

  function releaseMesh(mesh) {
    const data = mesh?.userData;
    if (!data?.projPose) return;
    if (mesh.rotation) {
      if (mesh.rotation.x === data.projLastPitch) mesh.rotation.x = data.projBasePitch;
      if (mesh.rotation.z === data.projLastRoll) mesh.rotation.z = data.projBaseRoll;
      if (data.projBaseOrder && mesh.rotation.order === data.projPose.rotationOrder) {
        mesh.rotation.order = data.projBaseOrder;
      }
    }
    if (data.projScaleDirty && mesh.scale && Number.isFinite(data.projBaseScaleX)
      && mesh.scale.x === data.projPose.sx && mesh.scale.y === data.projPose.sy && mesh.scale.z === data.projPose.sz) {
      if (typeof mesh.scale.set === 'function') mesh.scale.set(data.projBaseScaleX, data.projBaseScaleY, data.projBaseScaleZ);
      else { mesh.scale.x = data.projBaseScaleX; mesh.scale.y = data.projBaseScaleY; mesh.scale.z = data.projBaseScaleZ; }
    }
    if (mesh.matrixAutoUpdate === false && typeof mesh.updateMatrix === 'function') mesh.updateMatrix();
    for (const key of ['projPose', 'projOwner', 'projGeneration', 'projBornAt', 'projBasePitch', 'projBaseRoll',
      'projLastPitch', 'projLastRoll', 'projBaseOrder', 'projBaseScaleX', 'projBaseScaleY', 'projBaseScaleZ', 'projScaleDirty']) delete data[key];
  }

  function calculateCorkscrewOffset(entityId, simTime, backX, backZ, radius = 0.45, out = { x: 0, z: 0 }) {
    const phase = (Number(entityId || 0) * 19.1) + simTime * 24.0;
    // Perpendicular vector to velocity/back vector in XZ plane
    const perpX = -backZ;
    const perpZ = backX;
    const s = Math.sin(phase) * radius;
    out.x = perpX * s;
    out.z = perpZ * s;
    return out;
  }

  return {
    updateProjectileMotion,
    releaseMesh,
    calculateCorkscrewOffset,
  };
}

export const globalProjectileMotion = createProjectileMotionTracker();
