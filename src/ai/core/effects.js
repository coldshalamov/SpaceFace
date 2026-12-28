// Each effect has one live pass. Squad and pack doctrine orders share decide
// (warnings, break and cancellation), steer (posture and recoil), then fire
// (all vetoes before the elite tell). Only the specialist planner owns tools.
// Frame-wide work stays outside this per-pilot pass in tacticalAI: restore
// panic, vent and cohorts before think, reserve session attackers, rewrite
// Kilnback / Pallet Jack orders, then close squad and capital fire gates and
// step hostile body launches once against the shared doctrine store.
import { ManeuverKind } from '../contracts.js';
import { corsairWingCue } from '../corsairWing.js';
import { capitalScoreControls, capitalBossOrder } from '../capitalBossOrders.js';
import { nemesisFireAllowed } from '../nemesisTactics.js';
import { specialistPlanForEntity } from '../specialistPlans.js';
import { applySpecialistCounterplay } from '../specialistCounterplay.js';
import { applyMineLayerVerb } from '../mineLayerVerb.js';
import { applyNpcBombMirror } from '../npcBombMirror.js';
import { applyNpcFieldDeploy } from '../npcFieldDeploy.js';
import { getCombatKernel } from '../../combat/kernel.js';
import { isSwarmSpecialistRun, swarmSpecialistKind } from '../../data/swarmSpecialists.js';
import { CombatDoctrineId } from '../../data/aiPhaseTable.js';
import { PACK_TELL_FLOOR_TICKS } from '../../data/aiBehaviours.js';

// CW-AI item 9 — the doctrine already computes one `pressure_break` outcome when a hurt or
// heat-soaked hull decides to disengage. Announce that decision through the existing ai:flee
// surface (VFX vent, bark, presentation withdraw); one event per break, never one per tick.
function announcePressureBreak(ctxRef, entity, doctrine, announced, tick) {
  if (!entity || !doctrine || doctrine.outcome !== 'pressure_break') return false;
  const key = `${doctrine.doctrineId}:${doctrine.cycle}:${doctrine.phaseStartedTick}`;
  if (announced.get(entity) === key) return false;
  announced.set(entity, key);
  const bus = ctxRef && ctxRef.bus;
  if (!bus || typeof bus.emit !== 'function') return false;
  bus.emit('ai:flee', {
    entityId: entity.id,
    reason: 'pressure_break',
    doctrineId: doctrine.doctrineId,
    phase: doctrine.phase,
    targetId: doctrine.targetId == null ? null : doctrine.targetId,
    tick,
  });
  return true;
}

export function createCombatEffects(hooks) {
  // Presentation-only: a sent lane cue needs one cancellation if its doctrine disappears
  // without a phaseChanged receipt (notably when the target leaves sensor coverage).
  let committedLaneCues = new WeakMap();
  // CW-AI item 9 — a pressure break is one decision, announced once. Keyed by entity (WeakMap)
  // with the doctrine cycle/phase so a cached decision cannot re-emit on a skipped think tick.
  let pressureBreakAnnounced = new WeakMap();
  // Committed-corridor telegraphs suppressed by a live fire hold. entity -> the frozen
  // doctrine.telegraph object whose emit is still owed; identity expires with the phase.
  let heldLaneTelegraphs = new WeakMap();

  function reset() {
    committedLaneCues = new WeakMap();
    heldLaneTelegraphs = new WeakMap();
    pressureBreakAnnounced = new WeakMap();
  }

  function restoreCue(entity, cue) {
    heldLaneTelegraphs.set(entity, cue);
  }

  function decide(decision, entity, state, tick, liveStack, ctxRef) {
    const doctrine = corsairWingCue(decision && decision.combatDoctrine, entity, tick);
    // Staggered pilots can publish the same decision on consecutive ticks.
    // Its transition flags belong to the original tick. A held warning can
    // still be delivered later through pendingCue.
    const phaseChanged = doctrine?.phaseChanged && doctrine.phaseStartedTick === tick;
    const cueStarted = doctrine?.telegraphStarted && doctrine.telegraph?.startedTick === tick;
    announcePressureBreak(ctxRef, entity, doctrine, pressureBreakAnnounced, tick);
    const priorLane = entity && committedLaneCues.get(entity);
    const aim = doctrine?.aimCommit;
    const paintsLane = doctrine?.doctrineId === 'interceptor_flyby' || doctrine?.doctrineId === 'brawler_commit'
      || doctrine?.doctrineId === 'ranged_disengager';
    const targetGeneration = state.entities?.get?.(doctrine?.targetId)?.occupantGeneration;
    const sameLane = priorLane && aim && priorLane.sourceGeneration === entity.occupantGeneration
      && priorLane.doctrineId === doctrine.doctrineId && priorLane.targetId === doctrine.targetId
      && priorLane.targetGeneration === targetGeneration
      && priorLane.untilTick === aim.untilTick && priorLane.bearing === aim.bearing;
    if (priorLane && !sameLane) {
      // Only this lane's own changed phase carries its generation below. A forgotten
      // or replaced doctrine needs one cancellation through the existing receipt.
      const phaseWillCancel = phaseChanged && doctrine.doctrineId === priorLane.doctrineId
        && entity.occupantGeneration === priorLane.sourceGeneration;
      if (!phaseWillCancel && ctxRef.bus && typeof ctxRef.bus.emit === 'function') {
        ctxRef.bus.emit('ai:doctrinePhase', { entityId: decision.entityId, targetId: null,
          doctrineId: priorLane.doctrineId, phase: 'cancelled', aimCommit: null,
          sourceGeneration: priorLane.sourceGeneration, targetGeneration: priorLane.targetGeneration, tick });
      }
      committedLaneCues.delete(entity);
    }
    // Authored capital scores own their presentation; stock boss telegraphs would double-report.
    // A committed-corridor telegraph is the painted promise of a firing lane, so it may
    // only announce while the same admissions that gate this tick's volley would let a
    // shot through. A hull whose gun is held (swarm/arrival hold, squad token, mind veto,
    // nemesis or panic denial, suppressed stock fire) paints nothing rather than lying
    // about a volley it cannot release; if the hold lifts while that cue is still live,
    // the deferred emit below lands inside the same announce window instead of stranding
    // the warning. A cached pilot can still hold a previous order on its expiry tick.
    const cue = doctrine?.telegraph;
    const remaining = cue ? cue.startedTick + cue.durationTicks - tick : 0;
    const pendingCue = entity && remaining > 0 && heldLaneTelegraphs.get(entity) === cue ? cue : null;
    if (entity && !pendingCue && heldLaneTelegraphs.has(entity)) heldLaneTelegraphs.delete(entity);
    const committedCue = !!(doctrine && doctrine.telegraph && doctrine.aimCommit && doctrine.attackLine);
    const laneHeld = committedCue && (cueStarted || pendingCue)
      ? hooks.committedLaneFireHeld(entity, decision, state, liveStack)
      : null;
    if (laneHeld != null && entity) heldLaneTelegraphs.set(entity, doctrine.telegraph);
    else if (entity && pendingCue) heldLaneTelegraphs.delete(entity);
    const stockCues = doctrine && (cueStarted || pendingCue || phaseChanged)
      && !capitalScoreControls(state, decision.entityId) && typeof ctxRef.bus?.emit === 'function';
    if (stockCues
        && (cueStarted || pendingCue) && laneHeld == null) {
      ctxRef.bus.emit('ai:telegraph', {
        entityId: decision.entityId,
        targetId: doctrine.targetId,
        doctrineId: doctrine.doctrineId,
        phase: doctrine.phase,
        kind: doctrine.telegraph.kind,
        durationTicks: pendingCue ? remaining : doctrine.telegraph.durationTicks,
        attackLine: doctrine.attackLine || null,
        ...(paintsLane
          && doctrine.aimCommit ? { aimCommit: doctrine.aimCommit, sourceGeneration: entity?.occupantGeneration, targetGeneration } : {}),
        // FB-020: stage/edge so the listener can tell a mount-loss beat from a generic cue.
        bossStage: doctrine.bossStage || 0,
        turretEdge: doctrine.turretEdge || 0,
        tick,
      });
      if (paintsLane && entity && aim && Number.isSafeInteger(entity.occupantGeneration)) {
        committedLaneCues.set(entity, { sourceGeneration: entity.occupantGeneration,
          doctrineId: doctrine.doctrineId, targetId: doctrine.targetId, targetGeneration,
          untilTick: aim.untilTick, bearing: aim.bearing });
      }
    }
    if (stockCues && phaseChanged) {
      ctxRef.bus.emit('ai:doctrinePhase', {
        entityId: decision.entityId,
        targetId: doctrine.targetId,
        doctrineId: doctrine.doctrineId,
        flightProfile: doctrine.flightProfile,
        phase: doctrine.phase,
        fireWindow: doctrine.fireWindow,
        maneuverKind: doctrine.maneuverKind,
        attackLine: doctrine.attackLine || null,
        ...(paintsLane
          ? { aimCommit: doctrine.aimCommit || null, sourceGeneration: entity?.occupantGeneration, targetGeneration } : {}),
        bossStage: doctrine.bossStage || 0,
        turretEdge: doctrine.turretEdge || 0,
        tick,
      });
    }
    return doctrine;
  }

  function fire(decision, entity, state, tick, bus) {
    hooks.applyMindAwareFiringIntent(decision, state);
    hooks.applyNemesisFireGate(entity, state);
    hooks.applyShovePanicFireGate(entity, state);
    hooks.applyEliteChargeTell(entity, decision, state, tick, bus);
  }

  function publish(decision, entity, state, tick, liveStack, ctxRef) {
    const doctrine = decide(decision, entity, state, tick, liveStack, ctxRef);
    hooks.applyChoreographyFireWindow(liveStack, decision);
    hooks.applyEngagementPosture(entity, decision.combatDoctrine || null, state);
    hooks.applyTurretEdgeEffects(entity, doctrine, state);
    fire(decision, entity, state, tick, ctxRef?.bus);
    return doctrine;
  }

  return { publish, fire, reset, restoreCue };
}

// Grip owns the helm, so the held hull has no decision. Only an explicitly
// authored held verb may run without one.
export function applyHeldSpecialistVerb(cast, state, tick, ctxRef) {
  const held = cast && cast.gripped;
  if (!held || held.alive === false || !ctxRef) return null;
  const plan = specialistPlanForEntity(held);
  if (!plan || plan.whileHeld !== true) return null;
  applySpecialistTools(held, state, null, tick, ctxRef);
  return plan.id;
}

// Only scripted and specialist hulls carry these tools. Resolve suppression
// once on their decision edge, never once per tool or for every pack motor.
export function applySpecialistTools(entity, state, doctrine, tick, ctxRef) {
  if (!entity || capitalBossOrder(state, entity.id)?.suppressStockFire || !nemesisFireAllowed(entity, state)) return;
  const enemyId = entity.data?.lootTableId || entity.data?.enemyTypeId;
  const fieldsSys = ctxRef && ctxRef.registry && typeof ctxRef.registry.get === 'function'
    ? ctxRef.registry.get('fields')
    : null;
  if (specialistPlanForEntity(entity, enemyId) && ctxRef) {
    const kernel = getCombatKernel(ctxRef);
    applySpecialistCounterplay({
      state,
      specialist: entity,
      enemyId,
      doctrinePhase: doctrine && doctrine.phase,
      doctrine,
      tick,
      attachments: kernel && kernel.attachments,
      fields: fieldsSys,
      bus: ctxRef && ctxRef.bus,
    });
  }
  // The mine-layer's area-denial verb: the doctrine telegraphed `wake_mines` and is flying
  // its drop line; this port releases real mines behind the hull through the mines system.
  // PQ-205.02: the same telegraphed pass also calls bombs.drop / commandDetonate so the
  // pirate in front of the player lays a shootable drift bomb.
  if (doctrine && doctrine.doctrineId === CombatDoctrineId.MINE_LAYER_WAKE) {
    applyMineLayerVerb({
      state,
      entity,
      doctrinePhase: doctrine.phase,
      doctrineStartedTick: doctrine.phaseStartedTick,
      tick,
      placeMine: ctxRef.helpers && ctxRef.helpers.placeMine,
    });
    const bombsSys = ctxRef.registry && typeof ctxRef.registry.get === 'function'
      ? ctxRef.registry.get('bombs')
      : null;
    if (!(isSwarmSpecialistRun(state) && entity.data?.runCohort === 'survival'
      && swarmSpecialistKind(enemyId) === 'jackal')) {
      applyNpcBombMirror({ state, entity, doctrinePhase: doctrine.phase, bombs: bombsSys });
    }
  }
  if (fieldsSys) applyNpcFieldDeploy(entity, state, fieldsSys);
}

// Light packs have no combat doctrine record. They use the same event names,
// retaining their smaller payloads and the dart's entire visible fuse.
export function packTellTicks(arch) {
  return Math.max(arch.windupTicks, arch.attack === 'gun_pass' ? 1 : PACK_TELL_FLOOR_TICKS);
}

export function announcePackWindup(bus, rec, tick, player) {
  const arch = rec.arch;
  if (!bus || typeof bus.emit !== 'function') return;
  const tell = packTellTicks(arch);
  bus.emit('ai:telegraph', {
    entityId: rec.id,
    ...(rec.pass && { waspWing: rec.wing ?? rec.id, sourceGeneration: rec.generation, tags: ['wasp_pass'] }),
    targetId: player.id,
    doctrineId: rec.entity.data.ai.combatDoctrineId || arch.doctrineId,
    phase: arch.windupPhase,
    kind: arch.windupKind,
    durationTicks: arch.attack === 'ram_fuse' ? tell + arch.strikeMaxTicks : tell,
    windupTicks: tell,
    attackLine: null,
    bossStage: 0,
    turretEdge: 0,
    tick,
  });
}

export function announcePackPhase(bus, rec, tick, player, doctrineId, name, strike) {
  if (!bus || typeof bus.emit !== 'function') return;
  const arch = rec.arch;
  bus.emit('ai:doctrinePhase', {
    entityId: rec.id,
    ...(strike && rec.screenPost && { screenPost: rec.screenPost, sourceGeneration: rec.generation }),
    ...(rec.pass && { waspWing: rec.wing ?? rec.id, sourceGeneration: rec.generation }),
    targetId: player ? player.id : null,
    doctrineId,
    flightProfile: null,
    phase: name,
    fireWindow: strike && arch.attack !== 'ram_fuse',
    maneuverKind: strike ? ManeuverKind.INTERCEPT : ManeuverKind.ORBIT,
    attackLine: null,
    bossStage: 0,
    turretEdge: 0,
    tick,
  });
}

export function announceSearch(bus, rec, player, px, pz, tick) {
  bus?.emit?.(rec.searching ? 'ai:targetLost' : 'ai:targetReacquired', {
    entityId: rec.id, targetId: player.id, x: px, z: pz, tick });
}

export function announceWoundedFallback(bus, rec, tick) {
  bus?.emit?.('ai:doctrinePhase', { entityId: rec.id, doctrineId: rec.arch.doctrineId || 'pack',
    phase: 'wounded_fallback', tick });
}
