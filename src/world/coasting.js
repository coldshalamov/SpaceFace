// Craft and loose bodies the pilot cannot see or reach yet. They keep their class, their thinking
// and their job clock, but leave the physics solver: flightV3 answers their helm at a third of the
// rate and this file carries them along their velocity. Coming near, or anything the pilot does to
// them, puts them back in the solver on the same step.
import { RUNTIMES, isActivityPresentationMirror } from './activityJournal.js';
import { PIN_REASON, SIM_TIER, COLLISION_LOOKAHEAD_S, NEAR_ENTER_PAD_WU, NEAR_EXIT_PAD_WU } from './activityClassification.js';
import { carryUnsteppedBody, requestActivityReclassify } from './activityAdmission.js';
import { glassHalfExtents, TABLE_REFERENCE_SPEED_WU } from '../render/tabletopPolicy.js';
import { physicsReachForGlass } from './activityRuntime.js';
import { SIM_WINDOW_ASPECTS, simWindowOf } from './simWindow.js';
import { resolveSteeringView } from '../systems/racingSteer.js';
import { entityIndexLane } from '../core/entityIndexRead.js';
import { hasUnsentPush, nativePoseAsked } from '../core/physicsAuthority.js';

const ADMIT_TICKS = 8;          // each body is offered a rest this often
const FIGHT_HOLD_S = 3;         // the full ring stays this long after the last shot or lock
const CALLED_HOLD_S = 5;        // a body some system pushes, or asks for a pose, stays in the solver this long after
const WIDEST_CALM_ZOOM = 364;   // the camera opens this far by itself on the way into a passage
const PICTURE_LEAD_WU = 150;    // how far the picture's centre can run ahead of the ship
const TYPES = new Set(['ship', 'drone', 'asteroid', 'wreck', 'debris']);

const OWNERS = new WeakMap();
const lifeOf = entity => entity.occupantGeneration ?? 0;
const num = (value, fallback = 0) => (Number.isFinite(value) ? value : fallback);

function ownerFor(state) {
  let owner = OWNERS.get(state);
  if (!owner) {
    owner = { bodies: new Set(), hunted: new Set(), handled: new WeakMap(), pushed: new WeakMap(), fightUntil: -1, lastT: 0, reach: 0 };
    OWNERS.set(state, owner);
  }
  return owner;
}

function release(state, owner, entity) {
  owner.bodies.delete(entity);
  if (entity._coasting !== lifeOf(entity)) return;
  entity._coasting = undefined;
  if (state.entities?.get?.(entity.id) === entity) {
    requestActivityReclassify(state, entity, { physicsPublication: true });
  }
}

/** Once the pilot has hit, hitched or targeted a body it stays exact for the rest of its life. */
function noteHandled(state, runtime, owner) {
  const mark = id => {
    const entity = id == null ? null : state.entities.get(id);
    if (entity) owner.handled.set(entity, lifeOf(entity));
  };
  mark(runtime.pinFacts?.targetId);
  if (state.player?.tether?.active) mark(state.player.tether.targetId);
  for (const id of runtime.pinFacts?.damagedByPlayerUntil.keys() || []) mark(id);
}

/** The ring for this step: today's in a fight or the chase view, else what this window can show. */
function reachNow(state, runtime, owner, player, simTime) {
  const hunted = owner.hunted;
  hunted.clear();
  if (simTime < owner.lastT) owner.fightUntil = -1;
  owner.lastT = simTime;
  let fight = state.input?.fire === true || state.gyreSnare?.coreId != null || state.gyreSnare?.launchedId != null;
  for (const ship of state.entityIndex?.aiShips || state.entityList || []) {
    const combat = ship?.data?.combat;
    if (!combat || ship.alive === false) continue;
    const target = combat.targetId ?? combat.lockTarget;
    if (target == null) continue;
    if (target === player.id) fight = true;
    hunted.add(target);
  }
  if (!fight) {
    for (const shot of entityIndexLane(state, 'projectiles') || []) {
      if (shot?.alive !== false && (shot.data?.ownerId ?? shot.ownerId) === player.id) { fight = true; break; }
    }
  }
  if (fight) owner.fightUntil = simTime + FIGHT_HOLD_S;
  const full = runtime.physicsReachWu;
  if (simTime <= owner.fightUntil || resolveSteeringView(state) === 'racing') return full;

  const aspect = SIM_WINDOW_ASPECTS[simWindowOf(state)];
  const video = state.settings?.video;
  const fov = num(video?.fov, 50), tilt = num(state.camera?.tilt, 60), zoom = num(state.camera?.zoom, 144);
  const near = physicsReachForGlass(glassHalfExtents(zoom, fov, aspect, tilt), player);
  const wide = glassHalfExtents(Math.max(zoom, WIDEST_CALM_ZOOM), fov, aspect, tilt);
  const calm = Math.max(near, Math.hypot(wide.halfX, wide.halfZ) + PICTURE_LEAD_WU - NEAR_ENTER_PAD_WU);
  const over = Math.hypot(num(player.vel?.x), num(player.vel?.z)) - Math.max(TABLE_REFERENCE_SPEED_WU, num(player.maxSpeed));
  return Math.min(full, calm + Math.max(0, over) * COLLISION_LOOKAHEAD_S);
}

const JOB_PIN_ONLY = pins => pins.length === 1 && pins[0] === PIN_REASON.MISSION_CRITICAL;

function mayCoast(state, owner, entity, distance2, limit) {
  if (entity.alive === false || !entity.pos || !entity.vel || !TYPES.has(entity.type)) return false;
  if (!(distance2 > limit * limit) || entity.id === state.playerId || owner.hunted.has(entity.id)) return false;
  if (owner.handled.get(entity) === lifeOf(entity)) return false;
  const activity = entity.activity, pins = activity?.pins;
  if (!pins || (activity.simTier !== SIM_TIER.S0_EXACT && activity.simTier !== SIM_TIER.S1_NEAR)) return false;
  const data = entity.data || {};
  // Whatever the pilot has thrown or handled stays exact however far it goes.
  if (data.lastThrowerId === state.playerId || data.playerThrown === true || data.playerPushed === true) return false;
  const craft = entity.type === 'ship' || entity.type === 'drone';
  // A scenario's cast, characters and authored finds are read back from the solver by their own systems.
  if (data.scenarioActorId || data.authoredCharacter || data.persistenceOwner) return false;
  if (nativePoseAsked(entity, num(state.simTime), CALLED_HOLD_S)) return false;
  if (!craft) return pins.length === 0;
  if (!data.jobId && !data.activityActorSlotId && !data.trafficRole) return false;
  const ai = data.ai;
  // Anything that can fight keeps today's ring, so a fight starts from as far out as it always has.
  if (ai && ai.passive !== true) return false;
  if (ai?.huntPlayer === true || ai?.forcePlayerTarget === true) return false;
  if (data.wakeHaulerOf || data.ridingContainerId != null || data.boss || data.onboarding === true) return false;
  if (pins.length === 0) return true;
  if (!JOB_PIN_ONLY(pins) || !data.intent || typeof data.intent !== 'object') return false;
  // A contract, a predator's quarry or custody in transit is more than a job.
  if (entity.flags?.missionPinned || data.missionPinned || data.missionId || data.missionTag || data.transitCritical === true
    || data.predationRole || data.freightCustody || data.freightCustodyPersistence
    || ai?.predationRole || ai?.predationStatus || ai?.securityTargetId != null) return false;
  // A yard's own tugs work by contact and are not on the job board. A cast member between jobs may rest.
  if (!data.jobId) return !!data.activityActorSlotId;
  const job = state.npcJobs?.byId?.[data.jobId]?.job;
  return !!job && !job.payload?.requirePhysicalArrival;
}

const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Runs once a step, after the far table: who rests, who returns, and where the resting ones are now. */
export function tickCoasting(state, dt) {
  const runtime = state && RUNTIMES.get(state);
  if (!runtime?.ready || !(dt > 0) || isActivityPresentationMirror(state)) return;
  const owner = ownerFor(state);
  const player = state.entities?.get?.(state.playerId);
  const run = state.run, kind = run && (run.kind || run.mode);
  const swarm = !!run && (kind === 'survival' || kind === 'swarm' || run.ruleset === 'swarm');
  // A flight that names no window (a headless run, or a recording from before this) rests nothing.
  if (state.mode !== 'flight' || swarm || simWindowOf(state) === null || !player?.pos || player.alive === false) {
    for (const entity of owner.bodies) release(state, owner, entity);
    return;
  }
  const simTime = num(state.simTime), tick = state.tick | 0;
  noteHandled(state, runtime, owner);
  const reach = owner.reach = reachNow(state, runtime, owner, player, simTime);
  const back = reach + NEAR_ENTER_PAD_WU, rest = reach + NEAR_EXIT_PAD_WU;
  const px = player.pos.x, pz = player.pos.z;
  for (const entity of owner.bodies) {
    const dx = num(entity.pos?.x) - px, dz = num(entity.pos?.z) - pz;
    if (entity._coasting !== lifeOf(entity) || state.entities.get(entity.id) !== entity
      || !mayCoast(state, owner, entity, dx * dx + dz * dz, back)) { release(state, owner, entity); continue; }
    if (hasUnsentPush(entity)) { // only the solver can deliver it
      owner.pushed.set(entity, simTime + CALLED_HOLD_S);
      release(state, owner, entity);
      continue;
    }
    carryUnsteppedBody(entity, entity.vel.x, entity.vel.z, dt);
    const spin = num(entity.angVel);
    if (spin) entity.rot = wrap(num(entity.rot) + spin * dt);
  }
  for (const entity of runtime.physicsDynamics) {
    if ((tick + entity.id) % ADMIT_TICKS !== 0 || owner.bodies.has(entity)) continue;
    const dx = num(entity.pos?.x) - px, dz = num(entity.pos?.z) - pz;
    if (!mayCoast(state, owner, entity, dx * dx + dz * dz, rest) || simTime < (owner.pushed.get(entity) ?? -1)) continue;
    entity._coasting = lifeOf(entity);
    owner.bodies.add(entity);
    requestActivityReclassify(state, entity, { physicsPublication: true });
  }
}

/** For checks: how many bodies are resting, and the ring in force. */
export function coastingStats(state) {
  const owner = OWNERS.get(state);
  return owner ? { coasting: owner.bodies.size, reach: owner.reach } : null;
}
