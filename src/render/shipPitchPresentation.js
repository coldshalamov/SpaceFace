// Render-only craft pitch lean over CoreSystem's maintained ship/drone domain.
// Every craft remains updated while far-culled so returning to presentation cannot reveal stale lean.
//
// Massline UVP: when combat reports status_tumbling or drive-disabled, bank/pitch are driven by
// pure tumble body language (multi-axis thrash) instead of thrust lean. Physics is not written here.
import { isChaseFlight } from '../core/flight/chaseFlight.js';
import { finite } from '../core/math.js';
import { resolveGovernedCombatSpeed } from '../core/flight/propulsionCatalog.js';
import { isPlayerSaucer } from '../data/saucer.js';
import { entityIndexMarked } from '../core/entityIndexRead.js';
import {
  readControlLossPresentation,
  readTumbleRecoveryPresentation,
  resolveThrownBodyTrailPlan,
  resolveTumbleBodyLanguage,
  resolveTumbleRecoverPose,
} from './masslinePresentation.js';
import { readExternalPhysicsFeedback } from '../core/physicsAuthority.js';
import { representativeActorForId } from './representativeCombatActors.js';
import { hullSettlePace } from './bodyImpactCompression.js';
import { noteWorldLayer, worldNowFor, WORLD_DT_MAX_S } from './worldFrame.js';

// Epoch bumped when any craft writes active tumble / thrown-trail / recover
// body-language (a passive drift does not bump it). VFX consumers latch quiet walks against this so a tumble that
// starts without an entityIndexVersion bump still wakes. Soft-GPU fps not claimed.
let _pitchPresentationEpoch = 0;

export function pitchPresentationEpoch() {
  return _pitchPresentationEpoch;
}

function bumpPitchPresentationEpoch() {
  _pitchPresentationEpoch = (_pitchPresentationEpoch + 1) | 0;
}

const CONTROL_LOSS_SCRATCH = {
  mode: 'idle',
  tumbling: false,
  drifting: false,
  startedAt: null,
  until: null,
  spin: 0,
  elapsedS: 0,
  remainS: 0,
  cause: null,
  attackerId: null,
  playerCaused: false,
  dirX: NaN,
  dirZ: NaN,
  hitSide: 1,
  leverArm: null,
  startRot: NaN,
  startSpeed: NaN,
  phase: null,
  inDurationS: NaN,
  flipSpin: 0,
  tumbleDrag: NaN,
  pitchAngle: NaN,
  rollAngle: NaN,
  pitchVel: NaN,
  rollVel: NaN,
  updatedAt: NaN,
};

const THROWN_TRAIL_INPUT = {
  mode: 'idle',
  cause: null,
  playerCaused: false,
  isPlayer: false,
  alive: false,
  velocityX: 0,
  velocityZ: 0,
  radius: 0,
  reduced: false,
  targetRelevant: false,
};

// Reused option records for the massline presentation resolvers. The resolvers only read these,
// and every field is rewritten per craft before each call. Their results write back into the
// resident `pres.tumble` record so the frame pose path does not allocate; the idle-path record is
// separate so a prior craft's tumble cause/attacker can never leak into an idle result.
const TUMBLE_RECOVER_OPTS = {
  ageS: 0,
  windowS: 0.75,
  simTime: 0,
  fromBank: 0,
  fromPitch: 0,
  flightBank: 0,
  flightPitch: 0,
  flipAxis: 'pitch',
  visualSpinRate: 0,
  motionReduce: false,
  simPitchAngle: NaN,
  simRollAngle: NaN,
  simPitchVel: NaN,
  simRollVel: NaN,
  arrestLocked: false,
  arrestPitch: NaN,
  arrestRoll: NaN,
  targetPitch: NaN,
  targetRoll: NaN,
  arrestFrac: 0.68,
  pulseCount: NaN,
  pulseIndex: -1,
  pulseIntensity: 0,
  settlePhase: 0,
  noseOvershoot: 0,
  flipSign: NaN,
  yawSign: NaN,
  updatedAt: NaN,
};

// The resolver input is module-resident to avoid per-craft allocation. Every field that a live
// sim recovery mirror can carry must therefore be explicitly invalidated before the fallback
// path runs, or one craft's arrest signs/pulse schedule leaks into the next craft's recovery.
function resetTumbleRecoverFallbackOpts() {
  TUMBLE_RECOVER_OPTS.simPitchAngle = NaN;
  TUMBLE_RECOVER_OPTS.simRollAngle = NaN;
  TUMBLE_RECOVER_OPTS.simPitchVel = 0;
  TUMBLE_RECOVER_OPTS.simRollVel = 0;
  TUMBLE_RECOVER_OPTS.arrestLocked = false;
  TUMBLE_RECOVER_OPTS.arrestPitch = NaN;
  TUMBLE_RECOVER_OPTS.arrestRoll = NaN;
  TUMBLE_RECOVER_OPTS.targetPitch = NaN;
  TUMBLE_RECOVER_OPTS.targetRoll = NaN;
  TUMBLE_RECOVER_OPTS.arrestFrac = 0.68;
  TUMBLE_RECOVER_OPTS.pulseCount = NaN;
  TUMBLE_RECOVER_OPTS.pulseIndex = -1;
  TUMBLE_RECOVER_OPTS.pulseIntensity = 0;
  TUMBLE_RECOVER_OPTS.settlePhase = 0;
  TUMBLE_RECOVER_OPTS.noseOvershoot = 0;
  TUMBLE_RECOVER_OPTS.flipSign = NaN;
  TUMBLE_RECOVER_OPTS.yawSign = NaN;
  TUMBLE_RECOVER_OPTS.updatedAt = NaN;
}

const TUMBLE_BODY_OPTS = {
  mode: 'idle',
  cause: null,
  attackerId: null,
  playerCaused: false,
  angVel: 0,
  spin: 0,
  flipSpin: 0,
  leverArm: null,
  simTime: 0,
  elapsedS: 0,
  remainS: 0,
  motionReduce: false,
  phaseBias: 0,
  flightBank: 0,
  flightPitch: 0,
  rot: 0,
  dirX: NaN,
  dirZ: NaN,
  velX: 0,
  velZ: 0,
  hitSide: 1,
  startSpeed: NaN,
  phase: null,
  inDurationS: NaN,
  tumbleDrag: NaN,
  pitchAngle: NaN,
  rollAngle: NaN,
  pitchVel: NaN,
  rollVel: NaN,
  updatedAt: NaN,
};

const TUMBLE_IDLE_OPTS = {
  mode: 'idle',
  cause: null,
  attackerId: null,
  playerCaused: false,
  flightBank: 0,
  flightPitch: 0,
};

// Deliberately does NOT gate on `index.ready`: presentation only needs the marker+bucket, and
// test fixtures (and boot-window states before the first reconcile) supply shipLike without a
// ready flag. Callers keep their per-entity type predicate in both modes.
export function shipPitchCandidates(state) {
  const index = state && state.entityIndex;
  if (entityIndexMarked(index) && Array.isArray(index.shipLike)) {
    return index.shipLike;
  }
  return state && Array.isArray(state.entityList) ? state.entityList : [];
}

// Speed-only estimate for craft with no pilot command on this picture.
export function shipEngineDrive(entity) {
  if (!entity.vel) return 0;
  const speed = Math.hypot(entity.vel.x, entity.vel.z);
  const maxSpd = Math.max(1, entity.maxSpeed || 1);
  const hx = Math.cos(entity.rot), hz = Math.sin(entity.rot);
  const align = speed > 1 ? (entity.vel.x * hx + entity.vel.z * hz) / speed : 0;
  return Math.max(0, Math.min(1, (speed / maxSpd) * Math.max(0, align)));
}

// The steady thrust lean, and its only owner. shipMicroMotion adds the passing load of speeding
// up or braking and returns to zero once the speed holds.
const PITCH_LOAD_RATE = 6.0;
const PITCH_RETURN_RATE = 3.0;

function flightPitchTarget(entity, state, pilot) {
  if (entity.flags?.boosting) {
    // A runway hull settles onto its bow as the run builds. Any other has all of it at once.
    const built = entity._flightFrame?.buildUp;
    return built > 0 ? -0.05 - 0.1 * built : -0.13;
  }
  if (pilot) {
    // The governor can stop adding speed under a held throttle. A released
    // helm can be just as fast, but its nose should settle back to level.
    const command = entity._flightFrame?.commandedThrottle ?? entity.presentationThrottle;
    if (Number.isFinite(command)) {
      if (command <= 0 || !entity.vel) return 0;
      const cruise = resolveGovernedCombatSpeed(entity, state, entity.maxSpeed);
      const forward = entity.vel.x * Math.cos(entity.rot) + entity.vel.z * Math.sin(entity.rot);
      // Keep room for the brief squat off the starting line, then lean smoothly into cruise.
      const v = Math.min(1, Math.max(0, forward / Math.max(1, cruise)));
      return -0.055 * Math.min(1, command) * v * v * (3 - 2 * v);
    }
  }
  const drive = shipEngineDrive(entity);
  let target = 0;
  if (drive > 0.75) target = -0.055;
  else if (drive > 0.35) target = -0.025;
  return target;
}

function ensurePresentation(entity) {
  if (!entity.presentation || typeof entity.presentation !== 'object') {
    entity.presentation = {};
  }
  return entity.presentation;
}

function writeShipPresentationAngles(entity, bank, pitch, noteChanged) {
  if (noteChanged && (!Object.is(entity.bank, bank) || !Object.is(entity.pitch, pitch))) noteChanged(entity);
  entity.bank = bank;
  entity.pitch = pitch;
}

// The last admitted hit can stay on the player for many frames. Decode it once.
let lastShoveRaw, lastShove;
function mirroredShove(raw) {
  if (typeof raw !== 'string' || raw.length > 1024) return null;
  if (raw === lastShoveRaw) return lastShove;
  lastShoveRaw = raw;
  lastShove = null;
  const parts = raw.split('|');
  if (parts.length !== 4 || parts.some(part => !part.trim())) return null;
  const values = parts.map(Number);
  if (!values.every(Number.isFinite)) return null;
  const [tick, deltaX, deltaZ, deltaV] = values;
  lastShove = { tick, deltaX, deltaZ, deltaV };
  return lastShove;
}

// A player keeps control of world-plane heading while real external momentum rolls
// and pitches the displayed hull. A short damped spring takes signed admitted delta-V;
// it cannot manufacture a shove from a weapon activation or move a physics body.
const SHOVE_STALE_S = 0.5;
const SHOVE_JUMP_WU = 80;

// A new occupant, a jump in position or a long gap ends the old shove before it can be shown.
function poseIsStale(pose, entity, now) {
  const gap = now - pose.time;
  if (gap < 0 || gap > SHOVE_STALE_S) return true;
  if (pose.life !== entity.occupantGeneration) return true;
  if (!entity.pos || !Number.isFinite(pose.x)) return false;
  const speed = entity.vel ? Math.hypot(entity.vel.x, entity.vel.z) : 0;
  return Math.hypot(entity.pos.x - pose.x, entity.pos.z - pose.z) > SHOVE_JUMP_WU + speed * gap * 3;
}

// In third person an ended shove leaves its last roll in entity.bank. Remember that exact value:
// while the bank still equals it nobody else has written, so the normal path may level it. Any
// other value belongs to flight (flightV3, or the lane's facade row) and is left alone.
function endShove(entity,pres,shownBank){
  delete pres.externalShove;
  if(shownBank&&entity.bank===shownBank)pres.shoveBankLeft=shownBank;
}

function updatePlayerShovePose(state,entity,pres,now,motionReduce,flightPitch,flying,noteChanged){
  if(entity.id!==state.playerId)return false;
  const receipt=readExternalPhysicsFeedback(entity) ?? mirroredShove(entity.externalShoveReceipt);
  const tick=Number(state.tick)||0;
  let pose=pres.externalShove;
  const fresh=receipt&&receipt.tick<=tick&&tick-receipt.tick<=2&&receipt.tick!==pose?.receiptTick;
  if(pose&&poseIsStale(pose,entity,now)){endShove(entity,pres,pose.bank);pose=null;}
  if(!pose&&!fresh)return false;
  if(!pose)pose=pres.externalShove={receiptTick:-1,time:now,life:entity.occupantGeneration,x:NaN,z:NaN,
    lean:Math.abs(entity.pitch)<1?entity.pitch:flightPitch,bank:0,pitch:0,bv:0,pv:0};
  const shownBank=pose.bank;
  if(entity.pos){pose.x=entity.pos.x;pose.z=entity.pos.z;}
  if(fresh){
    pose.receiptTick=receipt.tick;
    const c=Math.cos(entity.rot),sn=Math.sin(entity.rot),scale=motionReduce?.14:1;
    const lateral=-receipt.deltaX*sn+receipt.deltaZ*c,forward=receipt.deltaX*c+receipt.deltaZ*sn;
    pose.bv+=lateral*.34*scale;pose.pv-=forward*.27*scale;
    pose.bv=Math.max(-5,Math.min(5,pose.bv));pose.pv=Math.max(-4,Math.min(4,pose.pv));
  }
  const dt=Math.min(WORLD_DT_MAX_S,Math.max(0,now-pose.time))*hullSettlePace(entity.mass);pose.time=now;
  // Closed-form critically damped response is stable during bursts and independent
  // of render cadence. A paused simulation neither integrates nor replays the receipt.
  // Hull weight stretches the time it takes, not how far it leans.
  const rate=9,decay=Math.exp(-rate*dt);
  const bankTerm=pose.bv+rate*pose.bank,pitchTerm=pose.pv+rate*pose.pitch;
  pose.bank=(pose.bank+bankTerm*dt)*decay;pose.bv=(pose.bv-rate*bankTerm*dt)*decay;
  pose.pitch=(pose.pitch+pitchTerm*dt)*decay;pose.pv=(pose.pv-rate*pitchTerm*dt)*decay;
  pose.bank=Math.max(-.42,Math.min(.42,pose.bank));pose.pitch=Math.max(-.31,Math.min(.31,pose.pitch));
  // The thrust lean keeps easing underneath, so a hit never snaps the nose to its target.
  const leanRate=Math.abs(flightPitch)>Math.abs(pose.lean)?PITCH_LOAD_RATE:PITCH_RETURN_RATE;
  pose.lean+=(flightPitch-pose.lean)*(1-Math.exp(-leanRate*dt));
  if(!fresh&&Math.abs(pose.bank)+Math.abs(pose.pitch)+Math.abs(pose.bv)+Math.abs(pose.pv)<.001){
    endShove(entity,pres,shownBank);return false;
  }
  if(pres.shoveBankLeft!==undefined)delete pres.shoveBankLeft;
  // Overhead the hull keeps the lean flight gave it, and shipMicroMotion draws this roll on top.
  writeShipPresentationAngles(entity, flying ? pose.bank : entity.bank, pose.lean + pose.pitch, noteChanged);
  return true;
}

/**
 * Update cosmetic pitch/bank. Thrust lean for normal flight; multi-axis thrash for tumble/drift.
 * Attaches entity.presentation.tumble intent for VFX consumers (RCS thrash, dead thruster, ribbons).
 */
export function updateShipPitchPresentation(state, frameDt, worldNowS = NaN) {
  // frameDt is the WorldFrame's dt; worldNowS its t (the renderer passes both).
  const dt = Math.min(WORLD_DT_MAX_S, Math.max(0, frameDt));
  noteWorldLayer('ship-tilt', dt);
  const bankLevelRate = 6.0;
  let updated = 0;
  let anyActiveBodyLanguage = false;
  const now = Number.isFinite(worldNowS) ? worldNowS : worldNowFor(state);
  const motionReduce = !!(state && state.settings && state.settings.video && state.settings.video.motionReduce);
  const video = state && state.settings && state.settings.video;
  const accessibility = state && state.settings && state.settings.accessibility;
  const reduced = !!((video && (video.motionReduce || video.flashReduce))
    || (accessibility && accessibility.flashReduce));
  const noteChanged = state?.render?.combatActors?.noteFacadeAnglesChanged;

  for (const entity of shipPitchCandidates(state)) {
    if (!entity || (entity.type !== 'ship' && entity.type !== 'drone')) continue;
    if (!entity.alive || (entity.flags && entity.flags.docked)) {
      if (entity.presentation?.pilotLean) entity.presentation.pilotLean = null;
      const staleTrail = entity.presentation && entity.presentation.thrownTrail;
      if (staleTrail) resolveThrownBodyTrailPlan(null, staleTrail);
      continue;
    }

    const pilot = state.playerId != null && entity.id === state.playerId;
    const flying = pilot && isChaseFlight(state);
    const overhead = pilot && !flying && entity.type === 'ship' && !isPlayerSaucer(entity);
    const flightPitch = flying ? finite(entity.pitch) : flightPitchTarget(entity, state, overhead);
    if (entity.pitch == null || entity.bank == null) {
      writeShipPresentationAngles(entity, entity.bank ?? 0, entity.pitch ?? 0, noteChanged);
    }

    const loss = readControlLossPresentation(state, entity, CONTROL_LOSS_SCRATCH);
    const pres = ensurePresentation(entity);
    const actor = representativeActorForId(state, entity.id);
    if (actor && actor !== entity && actor.presentation !== pres) {
      actor.presentation = pres;
    }
    const poseEnt = actor || entity;
    const recover = pres.tumbleRecover;
    const existingThrownTrail = pres.thrownTrail;
    const thrownCandidate = loss.mode === 'tumbling'
      && loss.cause === 'thrown'
      && loss.playerCaused === true;
    if (existingThrownTrail || thrownCandidate) {
      const vel = poseEnt.vel || entity.vel;
      THROWN_TRAIL_INPUT.mode = loss.mode;
      THROWN_TRAIL_INPUT.cause = loss.cause;
      THROWN_TRAIL_INPUT.playerCaused = loss.playerCaused;
      THROWN_TRAIL_INPUT.isPlayer = entity.id === state.playerId;
      THROWN_TRAIL_INPUT.alive = entity.alive === true;
      THROWN_TRAIL_INPUT.velocityX = vel && vel.x;
      THROWN_TRAIL_INPUT.velocityZ = vel && vel.z;
      THROWN_TRAIL_INPUT.radius = poseEnt.radius || entity.radius;
      THROWN_TRAIL_INPUT.reduced = reduced;
      THROWN_TRAIL_INPUT.targetRelevant = !!(state.player
        && state.player.targetId === entity.id);
      pres.thrownTrail = resolveThrownBodyTrailPlan(
        THROWN_TRAIL_INPUT,
        existingThrownTrail || {},
      );
      if (pres.thrownTrail && pres.thrownTrail.active) anyActiveBodyLanguage = true;
    }

    const simRecover = readTumbleRecoveryPresentation(state, entity, now);
    if (pres.pilotLean && (!overhead || loss.mode === 'tumbling' || loss.mode === 'drifting'
        || simRecover || recover || pres.wasTumbling)) pres.pilotLean = null;

    if (loss.mode === 'tumbling' || loss.mode === 'drifting') {
      if (pres.tumbleRecover) delete pres.tumbleRecover;
      TUMBLE_BODY_OPTS.mode = loss.mode;
      TUMBLE_BODY_OPTS.cause = loss.cause;
      TUMBLE_BODY_OPTS.attackerId = loss.attackerId;
      TUMBLE_BODY_OPTS.playerCaused = loss.playerCaused;
      TUMBLE_BODY_OPTS.angVel = Number.isFinite(poseEnt.angVel) ? poseEnt.angVel : entity.angVel;
      TUMBLE_BODY_OPTS.spin = loss.spin;
      TUMBLE_BODY_OPTS.flipSpin = loss.flipSpin;
      TUMBLE_BODY_OPTS.leverArm = loss.leverArm;
      TUMBLE_BODY_OPTS.simTime = now;
      TUMBLE_BODY_OPTS.elapsedS = loss.startedAt == null ? loss.elapsedS : Math.max(0, now - loss.startedAt);
      TUMBLE_BODY_OPTS.remainS = loss.until == null ? loss.remainS : Math.max(0, loss.until - now);
      TUMBLE_BODY_OPTS.motionReduce = motionReduce;
      TUMBLE_BODY_OPTS.phaseBias = Number(entity.id) % 17;
      TUMBLE_BODY_OPTS.flightBank = 0;
      TUMBLE_BODY_OPTS.flightPitch = flightPitch;
      TUMBLE_BODY_OPTS.rot = Number.isFinite(loss.startRot) ? loss.startRot : poseEnt.rot;
      TUMBLE_BODY_OPTS.dirX = loss.dirX;
      TUMBLE_BODY_OPTS.dirZ = loss.dirZ;
      TUMBLE_BODY_OPTS.velX = poseEnt.vel && poseEnt.vel.x;
      TUMBLE_BODY_OPTS.velZ = poseEnt.vel && poseEnt.vel.z;
      TUMBLE_BODY_OPTS.hitSide = loss.hitSide;
      TUMBLE_BODY_OPTS.startSpeed = loss.startSpeed;
      TUMBLE_BODY_OPTS.phase = loss.phase;
      TUMBLE_BODY_OPTS.inDurationS = loss.inDurationS;
      TUMBLE_BODY_OPTS.tumbleDrag = loss.tumbleDrag;
      TUMBLE_BODY_OPTS.pitchAngle = loss.pitchAngle;
      TUMBLE_BODY_OPTS.rollAngle = loss.rollAngle;
      TUMBLE_BODY_OPTS.pitchVel = loss.pitchVel;
      TUMBLE_BODY_OPTS.rollVel = loss.rollVel;
      TUMBLE_BODY_OPTS.updatedAt = loss.updatedAt;
      const body = resolveTumbleBodyLanguage(TUMBLE_BODY_OPTS, pres.tumble || (pres.tumble = {}));
      // Own bank/pitch for the active tumble (last presentation writer before mesh pose apply).
      writeShipPresentationAngles(entity, body.bank, body.pitch, noteChanged);
      // Remember latest pose so fallback recovery can ease out cleanly if simRecover is absent.
      pres._lastTumbleBank = body.bank;
      pres._lastTumblePitch = body.pitch;
      pres._lastTumbleFlipAxis = body.flipAxis;
      pres._lastTumbleSpinRate = body.visualSpinRate;
      pres.tumble = body;
      // A drift is a slow passive coast: it sheds no tumble trail, so it does not wake the
      // VFX walk every frame. Thrash (tumbling) does.
      if (loss.mode === 'tumbling') {
        anyActiveBodyLanguage = true;
        pres.wasTumbling = true;
      }
      updated++;
      continue;
    }

    if (simRecover) {
      pres.wasTumbling = false;
      if (pres.tumbleRecover) delete pres.tumbleRecover;
      const startT = finite(simRecover.startedAt, now);
      const endT = finite(simRecover.until, entity.data && entity.data.recoveringUntil);
      TUMBLE_RECOVER_OPTS.ageS = Math.max(0, now - startT);
      TUMBLE_RECOVER_OPTS.windowS = Math.max(0.05, finite(simRecover.durationS, endT - startT));
      TUMBLE_RECOVER_OPTS.simTime = now;
      TUMBLE_RECOVER_OPTS.fromBank = finite(pres._lastTumbleBank, entity.bank);
      TUMBLE_RECOVER_OPTS.fromPitch = finite(pres._lastTumblePitch, entity.pitch);
      TUMBLE_RECOVER_OPTS.flightBank = 0;
      TUMBLE_RECOVER_OPTS.flightPitch = flightPitch;
      TUMBLE_RECOVER_OPTS.flipAxis = pres._lastTumbleFlipAxis || 'pitch';
      TUMBLE_RECOVER_OPTS.visualSpinRate = Math.hypot(finite(simRecover.pitchVel, 0), finite(simRecover.rollVel, 0));
      TUMBLE_RECOVER_OPTS.motionReduce = motionReduce;
      TUMBLE_RECOVER_OPTS.simPitchAngle = finite(simRecover.pitchAngle, NaN);
      TUMBLE_RECOVER_OPTS.simRollAngle = finite(simRecover.rollAngle, NaN);
      TUMBLE_RECOVER_OPTS.simPitchVel = finite(simRecover.pitchVel, 0);
      TUMBLE_RECOVER_OPTS.simRollVel = finite(simRecover.rollVel, 0);
      TUMBLE_RECOVER_OPTS.arrestLocked = simRecover.arrestLocked === true;
      TUMBLE_RECOVER_OPTS.arrestPitch = finite(simRecover.arrestPitch, NaN);
      TUMBLE_RECOVER_OPTS.arrestRoll = finite(simRecover.arrestRoll, NaN);
      TUMBLE_RECOVER_OPTS.targetPitch = finite(simRecover.targetPitch, NaN);
      TUMBLE_RECOVER_OPTS.targetRoll = finite(simRecover.targetRoll, NaN);
      TUMBLE_RECOVER_OPTS.arrestFrac = finite(simRecover.arrestFrac, 0.68);
      TUMBLE_RECOVER_OPTS.pulseCount = finite(simRecover.pulseCount, 2);
      TUMBLE_RECOVER_OPTS.pulseIndex = finite(simRecover.pulseIndex, -1);
      TUMBLE_RECOVER_OPTS.pulseIntensity = finite(simRecover.pulseIntensity, 0);
      TUMBLE_RECOVER_OPTS.settlePhase = finite(simRecover.settlePhase, 0);
      TUMBLE_RECOVER_OPTS.noseOvershoot = finite(simRecover.noseOvershoot, 0);
      TUMBLE_RECOVER_OPTS.flipSign = finite(simRecover.flipSign, 1);
      TUMBLE_RECOVER_OPTS.yawSign = finite(simRecover.yawSign, 1);
      TUMBLE_RECOVER_OPTS.updatedAt = finite(simRecover.updatedAt, now);
      const body = resolveTumbleRecoverPose(TUMBLE_RECOVER_OPTS, pres.tumble || (pres.tumble = {}));
      writeShipPresentationAngles(entity, body.bank, body.pitch, noteChanged);
      pres.tumble = body;
      if (body.recovering) anyActiveBodyLanguage = true;
      updated++;
      continue;
    }

    if (recover && Number.isFinite(recover.until) && now < recover.until) {
      const ageS = Math.max(0, now - finite(recover.startedAt, now));
      TUMBLE_RECOVER_OPTS.ageS = ageS;
      TUMBLE_RECOVER_OPTS.windowS = Math.max(0.05, finite(recover.until, now) - finite(recover.startedAt, now));
      TUMBLE_RECOVER_OPTS.simTime = now;
      TUMBLE_RECOVER_OPTS.fromBank = finite(recover.fromBank, entity.bank);
      TUMBLE_RECOVER_OPTS.fromPitch = finite(recover.fromPitch, entity.pitch);
      TUMBLE_RECOVER_OPTS.flightBank = 0;
      TUMBLE_RECOVER_OPTS.flightPitch = flightPitch;
      TUMBLE_RECOVER_OPTS.flipAxis = recover.flipAxis;
      TUMBLE_RECOVER_OPTS.visualSpinRate = recover.visualSpinRate;
      TUMBLE_RECOVER_OPTS.motionReduce = motionReduce;
      resetTumbleRecoverFallbackOpts();
      const body = resolveTumbleRecoverPose(TUMBLE_RECOVER_OPTS, pres.tumble || (pres.tumble = {}));
      writeShipPresentationAngles(entity, body.bank, body.pitch, noteChanged);
      pres.tumble = body;
      if (!body.recovering) delete pres.tumbleRecover;
      else anyActiveBodyLanguage = true;
      updated++;
      continue;
    }

    // Transition: was tumbling last frames, status cleared without simRecover → fallback settle.
    if (pres.wasTumbling) {
      pres.wasTumbling = false;
      const simRecoverUntil = entity.data && Number.isFinite(entity.data.recoveringUntil)
        ? entity.data.recoveringUntil : NaN;
      const recoverUntil = simRecoverUntil > now ? simRecoverUntil : now + 0.65;
      pres.tumbleRecover = {
        startedAt: now,
        until: recoverUntil,
        fromBank: finite(pres._lastTumbleBank, entity.bank),
        fromPitch: finite(pres._lastTumblePitch, entity.pitch),
        flipAxis: pres._lastTumbleFlipAxis,
        visualSpinRate: finite(pres._lastTumbleSpinRate, 0),
      };
      TUMBLE_RECOVER_OPTS.ageS = 0;
      TUMBLE_RECOVER_OPTS.windowS = Math.max(0.05, recoverUntil - now);
      TUMBLE_RECOVER_OPTS.simTime = now;
      TUMBLE_RECOVER_OPTS.fromBank = pres.tumbleRecover.fromBank;
      TUMBLE_RECOVER_OPTS.fromPitch = pres.tumbleRecover.fromPitch;
      TUMBLE_RECOVER_OPTS.flightBank = 0;
      TUMBLE_RECOVER_OPTS.flightPitch = flightPitch;
      TUMBLE_RECOVER_OPTS.flipAxis = pres.tumbleRecover.flipAxis;
      TUMBLE_RECOVER_OPTS.visualSpinRate = pres.tumbleRecover.visualSpinRate;
      TUMBLE_RECOVER_OPTS.motionReduce = motionReduce;
      resetTumbleRecoverFallbackOpts();
      const body = resolveTumbleRecoverPose(TUMBLE_RECOVER_OPTS, pres.tumble || (pres.tumble = {}));
      writeShipPresentationAngles(entity, body.bank, body.pitch, noteChanged);
      pres.tumble = body;
      anyActiveBodyLanguage = true;
      updated++;
      continue;
    }

    // The next worker pose restores the simulation angles. Keep the spring
    // on the presentation shared by the helm and its visible packet actor.
    const previousPitch = entity.pitch;
    let lean = null;
    if (overhead) {
      lean = pres.pilotLean;
      if (lean && !poseIsStale(lean, entity, now)) entity.pitch = lean.pitch;
      else lean = pres.pilotLean = { life: entity.occupantGeneration };
      lean.time = now;
      lean.x = entity.pos?.x;
      lean.z = entity.pos?.z;
    }
    if (updatePlayerShovePose(state, entity, pres, now, motionReduce, flightPitch, flying, noteChanged)) {
      if (lean) lean.pitch = entity.pitch;
      anyActiveBodyLanguage = true;
      updated++;
      continue;
    }

    // Normal thrust lean (pitch only; bank remains flight-owned unless left on a full-turn
    // multiple from a rolled tumble, or still holding the last roll of an ended shove).
    // Keeping the nearest 2*pi level equivalent prevents unwinding completed turns back to 0.
    const previousBank = entity.bank;
    const levelPitch = flightPitch + Math.round((entity.pitch - flightPitch) / (Math.PI * 2)) * Math.PI * 2;
    const turns = levelPitch - flightPitch;
    const loading = Math.abs(flightPitch) > Math.abs(entity.pitch - turns);
    const pitchRate = (loading ? PITCH_LOAD_RATE : PITCH_RETURN_RATE) * hullSettlePace(entity.mass);
    entity.pitch += (levelPitch - entity.pitch) * (1 - Math.exp(-pitchRate * dt));
    if (Math.abs(entity.pitch) < 0.0005 && Math.abs(flightPitch) < 0.0005) entity.pitch = 0;
    if (lean) lean.pitch = entity.pitch;
    const shoveBank = pres.shoveBankLeft !== undefined && entity.bank === pres.shoveBankLeft;
    if (shoveBank || Math.abs(entity.bank) > Math.PI) {
      const levelBank = Math.round(entity.bank / (Math.PI * 2)) * Math.PI * 2;
      entity.bank += (levelBank - entity.bank) * (1 - Math.exp(-bankLevelRate * dt));
      if (shoveBank && Math.abs(entity.bank - levelBank) < 0.0005) entity.bank = levelBank || 0;
      else if (shoveBank) pres.shoveBankLeft = entity.bank;
    }
    // Level, or rewritten by flight: the shove no longer owns any of it.
    if (pres.shoveBankLeft !== undefined && entity.bank !== pres.shoveBankLeft) delete pres.shoveBankLeft;
    if (noteChanged && (!Object.is(entity.pitch, previousPitch) || !Object.is(entity.bank, previousBank))) {
      noteChanged(entity);
    }
    if (pres.tumble) {
      TUMBLE_IDLE_OPTS.flightBank = entity.bank;
      TUMBLE_IDLE_OPTS.flightPitch = entity.pitch;
      pres.tumble = resolveTumbleBodyLanguage(TUMBLE_IDLE_OPTS, pres.tumble);
    }
    updated++;
  }

  if (anyActiveBodyLanguage) bumpPitchPresentationEpoch();
  return updated;
}
