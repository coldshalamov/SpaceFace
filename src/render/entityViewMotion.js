// Visible-row effects and world-clock motion.
import { isChaseFlight } from '../core/flight/chaseFlight.js';
import { applyStationDockLampFlash } from './shipEffectPools.js';
import { isOrchardFrame } from '../data/anvilOrchardIdentity.js';
import { registerAsteroidBaseLeaf, releaseAsteroidInstancesForEntity, submitAsteroidPose } from './instanceLayer/instanceLayer.js';
import { syncOpticCellSkin } from './opticCellPresentation.js';
import { applyLocalMotionPose } from './instanceLayer/poseOffsets.js';
import { noteRenderEntityOwnerSignal } from './renderEntityFrame.js';
import { isAnimatedDamageState } from './ships/shipDamage.js';
import { globalShipMicroMotion } from './shipMicroMotion.js';
import { globalForgeCrown } from './forgeRegentCrown.js';
import { globalLawArenaDressing } from './lawArenaDressing.js';
import { createFlightOverheadPresentation } from './flightOverheadPresentation.js';
import { globalAsteroidMotion } from './asteroidMotionPresentation.js';
import { globalPickupMotion, pickupMotionTarget } from './pickupMotionPresentation.js';
import { globalInfrastructureMotion } from './infrastructureMotion.js';
import { globalProjectileMotion } from './projectileMotionPresentation.js';
import { globalOrdnanceMotion } from './ordnanceMotionPresentation.js';
import { syncHullHitFlash } from './hullHitFlash.js';
import { readHullSeam } from './hullSeam.js';
import { applyBodyImpactCompression } from './bodyImpactCompression.js';
import { swarmCombatShieldRadius, updateEntityShieldBubblePresentation } from './weapons/shieldBubblePresentation.js';

// Presentation for one admitted row. Visibility, pose admission and fault recovery
// stay in the sweep. Scratches are consumed synchronously, never stored by a mesh.
const seamScratch = { level: 0, charge: 0, dim: false, half: 1 };
const overhead = { reducedFlash: false };
const craft = {};

// A paced sweep clears frame.craft on resume. The pilot can change between slices.
function craftOptions(state, a11y) {
  const pilot = state.player;
  const tether = pilot?.tether;
  craft.motionReduce = a11y.reducedMotion;
  craft.playerMiningActive = !!pilot?.miningBeam?.active;
  craft.playerId = state.playerId;
  craft.chase = isChaseFlight(state);
  craft.playerTargetId = pilot && pilot.targetId;
  craft.entities = state.entities;
  craft.frameRecord = state.render?.frameRecord;
  craft.run = state.run;
  craft.tetherActive = !!tether?.active;
  craft.tetherTargetId = tether ? tether.targetId : null;
  craft.orbit = pilot?.telekinesis?.orbit;
  craft.tetherLoad = Number.isFinite(tether?.load) ? tether.load : 0;
  craft.tetherPhase = tether?.phase || '';
  craft.flashReduce = a11y.reducedFlash;
  craft.arenaId = state.run?.arenaId || null;
  return craft;
}

function move(frame, entity, mesh, typeName, isCraft, machineAwake) {
  const { owner, simNow: simTime, presFrameDt: frameDt, a11y, framePlayer } = frame;
  if (isCraft) {
    if (!machineAwake) return;
    const options = frame.craft ||= craftOptions(owner.state, a11y);
    globalShipMicroMotion.updateCraftMicroMotion(entity, mesh, simTime, frameDt, options);
    globalForgeCrown.updateForgeCrown(entity, mesh, simTime, frameDt, options);
    globalLawArenaDressing.updateBossDressing(entity, mesh, simTime, frameDt, options);
  } else if (typeName === 'projectile') {
    const pose = globalProjectileMotion.updateProjectileMotion(entity, mesh, simTime, frameDt, a11y);
    if (pose) applyLocalMotionPose(mesh, pose);
  } else if (typeName === 'asteroid' && machineAwake) {
    const pose = globalAsteroidMotion.updateAsteroidMotion(entity, mesh, simTime, frameDt, a11y);
    if (pose) submitAsteroidPose(owner._asteroidInstancePool, pose.body, pose);
  } else if (typeName === 'pickup') {
    const pose = globalPickupMotion.updatePickupMotion(entity, mesh, simTime, frameDt, framePlayer, a11y, owner.state);
    if (pose) applyLocalMotionPose(pickupMotionTarget(mesh), pose);
  } else if (typeName === 'bomb' || typeName === 'mine' || typeName === 'vectormine'
      || typeName === 'charge' || typeName === 'payload' || typeName === 'beacon') {
    const pose = globalOrdnanceMotion.updateOrdnanceMotion(entity, mesh, simTime, frameDt, framePlayer, a11y);
    if (pose) applyLocalMotionPose(mesh, pose);
  } else if (machineAwake && (typeName === 'station' || typeName === 'place')) {
    if (entity.data?.isGate || entity.data?.isWormhole) {
      globalInfrastructureMotion.updateGateMotion(entity, mesh, simTime, frameDt, framePlayer, a11y);
    } else if (typeName === 'station') {
      globalInfrastructureMotion.updateStationMotion(entity, mesh, simTime, frameDt, a11y);
      const dock = owner.state.render?.lampFlashes?.dock;
      const flashes = dock instanceof Map ? dock : null;
      if (entity.data?.dockLampsFlashing || flashes?.has(entity.id)) {
        applyStationDockLampFlash(mesh, entity, simTime, a11y.reducedFlash, flashes);
      }
    }
  } else if (typeName === 'wreck' && !isOrchardFrame(entity)) {
    globalShipMicroMotion.updateDeathSpiral(entity, mesh, simTime, frameDt, a11y);
    globalInfrastructureMotion.updateWreckMotion(entity, mesh, simTime, frameDt, a11y);
  }
}

function syncPlayer(owner, entity, mesh, simNow, dt) {
  owner._livingHullPresentation?.sync(entity.data && entity.data.livingHull, simNow, entity);
  owner._crucibleGhostPresentation?.sync(owner.state, mesh);
  owner._phaseBlinkPresentation?.sync(owner.state, mesh, (pos, out) => {
    if (typeof owner._frameMembrane?.toLocal === 'function') return owner._frameMembrane.toLocal(pos, out);
    out.x = pos.x;
    out.z = pos.z;
    return out;
  }, dt);
}

export function updateEntityViewMotion(frame, entity, mesh, userData, typeName, isPlayer, runClosures, farSpeck) {
  const { owner, simNow, presFrameDt, a11y, authoredNow } = frame;
  if (entity) {
    const isCraft = typeName === 'ship' || typeName === 'drone' || typeName === 'freighter';
    const detailed = runClosures && !farSpeck;
    // Charge changes the next shot. A visible prism must spend and
    // rekindle even when distance or a held picture stops its tumble.
    if (userData.sfOpticSkin && syncOpticCellSkin(entity, mesh, a11y.reducedFlash ? 0 : simNow)) {
      const pool = owner._asteroidInstancePool;
      // The glass and its inclusions change shared material buckets together.
      if (pool && !pool.disposed) {
        releaseAsteroidInstancesForEntity(pool, entity.id, mesh);
        registerAsteroidBaseLeaf(pool, entity, mesh);
      }
    }
    if (detailed && userData.updateRuntimeState) userData.updateRuntimeState(entity, simNow);
    if (typeName === 'ship' || owner._nemesisHullPresentations?.size) {
      owner._syncNemesisHullPresentation?.(entity, mesh);
    }
    if (isPlayer) syncPlayer(owner, entity, mesh, simNow, presFrameDt);
    if (detailed && userData.livingMachineAwake !== false && userData.updateWorldSitePresentation) {
      userData.updateWorldSitePresentation(entity, simNow, a11y);
    }
    if (!farSpeck) {
      const seam = isCraft
        ? readHullSeam(entity, globalShipMicroMotion.peekRecord(entity.id), simNow, a11y, seamScratch) : null;
      syncHullHitFlash(entity.id, mesh, simNow, frame.reduceHitFlash, undefined, seam);
    }
    if (runClosures) {
      // Wounded hulls animate continuously. Commit latches only after a successful
      // update so row recovery retries any transition that threw.
      if (userData.updateDamageState && (entity.hull !== userData._dmgHull || entity.shield !== userData._dmgShield
          || entity.alive !== userData._dmgAlive || (entity.alive !== false && isAnimatedDamageState(entity)))) {
        userData.updateDamageState(entity, simNow);
        noteRenderEntityOwnerSignal(owner._entityFrame, entity.id, mesh);
        userData._dmgHull = entity.hull;
        userData._dmgShield = entity.shield;
        userData._dmgAlive = entity.alive;
      }
      if (userData.updateDriveState) userData.updateDriveState(entity, simNow);
    }
    // Sleeping decoration still needs exact shoe, pad and collar poses.
    if (detailed && userData.livingMachineAwake !== false && userData.updateAuthoredMotion) {
      // Physical gestures use the same epoch as the worker's event times.
      // Decorative phase can advance while the player is looking at a menu.
      const t = entity.characterClock || typeName === 'fauna' ? simNow : authoredNow;
      userData.updateAuthoredMotion(entity, t, a11y, owner.state);
    } else if (userData.updateCeresPhysicalState) {
      userData.updateCeresPhysicalState(entity, a11y);
    } else if (userData.updateOrchardPhysicalState) {
      userData.updateOrchardPhysicalState(entity, owner.state);
    }
    if (!farSpeck && presFrameDt > 0) {
      const machineAwake = userData.livingMachineAwake !== false;
      move(frame, entity, mesh, typeName, isCraft, machineAwake);
    } else if (!farSpeck && presFrameDt === 0 && isCraft && !userData.freeAttitude
        && owner._viewSyncSeq > 0 && userData.sfPoseWriteSeq === owner._viewSyncSeq) {
      globalShipMicroMotion.restoreCraftTilt(entity, mesh, simNow);
    } else if (!farSpeck && presFrameDt === 0 && userData.updateSwitchyardCar) {
      userData.pickupFlashReduced = !!(a11y.reducedFlash || a11y.flashReduce);
      userData.updateSwitchyardCar(entity);
    } else if (!farSpeck && presFrameDt === 0 && userData.updateFrontierJoint) {
      const joint = userData.updateFrontierJoint(entity);
      if (joint) applyLocalMotionPose(mesh, joint);
    } else if (!farSpeck && presFrameDt === 0 && typeName === 'wreck' && !isOrchardFrame(entity)) {
      // A held photo can rewrite the root. Restore its spiral without advancing drift.
      globalShipMicroMotion.updateDeathSpiral(entity, mesh, simNow, 0, a11y);
    }
  }
  if (isPlayer && owner.scene) {
    frame.overheadCuesSeen = true;
    owner._overheadCues ||= createFlightOverheadPresentation(owner.scene);
    overhead.reducedFlash = a11y.reducedFlash || !!frame.settings.video?.flashReduce;
    owner._overheadCues.sync(entity, mesh, presFrameDt, owner.state, overhead);
  }
  if (!entity) return;
  if (!farSpeck) applyBodyImpactCompression(entity.id, mesh, owner.state.render?.bodyImpactCompression);
  const bubble = userData.shieldBubble;
  if (!bubble) return;
  updateEntityShieldBubblePresentation(entity, bubble, frame.now, simNow, a11y.reducedMotion === true, presFrameDt, isPlayer ? owner.state.run : null);
  if (owner.state.run?.kind === 'survival') {
    const shell = swarmCombatShieldRadius(entity.radius);
    const { x, y, z } = bubble.scale;
    if (Math.abs(x - shell) > 0.01 || Math.abs(y - shell) > 0.01 || Math.abs(z - shell) > 0.01) {
      bubble.scale.setScalar(shell);
    }
  }
}
