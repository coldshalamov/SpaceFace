// A squad seat either advances its action or holds it. Both paths return one
// order to the same publisher. Held orders keep steering from the current pose.
import { applyEnemyMindBehavior, applyEnemyMindDirective, applyEnemyMindSelection, enemyMindDecisionChanged } from '../enemyMind/adapter.js';
import { NORMALIZED_THRUSTER_REQUEST_FLAG, ObjectiveKind } from '../contracts.js';
import { bindSteeringGoal } from '../maneuver.js';
import { normalizeCombatDoctrineId, overrideDirectiveForCombatDoctrine } from '../combatDoctrine.js';
import { overrideDirectiveForWingOrder, perceptionForWingOrderCombatDoctrine } from '../doctrine.js';

export function planSquadMember(brain, tick, member, squad, perception, mindPlans, freeze) {
  const priorDecision = brain.lastDecisionByEntity.get(member.id);
  const due = brain.lastDueMembers.has(member.id);
  const squadDirective = squad.directives.get(member.id);
  if (!perception || !squadDirective) return null;
  // A wave hunt already supplies its own course.
  const mind = perception.self?.swarmHunt ? null : mindPlans?.get(member.id) ?? null;
  // Most held turns only retick the current controls. Defer normalizing
  // wing assignments and building new orders until steering actually uses one.
  if (!due && priorDecision && brain.thinkPeriodTicks > 1) {
    return steerHeld(brain, tick, priorDecision, perception, squadDirective, priorDecision.combatDoctrine, mind, freeze);
  }
  const directive = memberDirective(squadDirective, perception, mind, freeze);
  const doctrineId = normalizeCombatDoctrineId(directive.combatDoctrineId, perception.self && perception.self.combatDoctrineId);
  const retreatOrdered = directive.objective && directive.objective.kind === ObjectiveKind.RETREAT;
  const objectiveKind = directive.objective && directive.objective.kind;
  const combatOrdered = objectiveKind === ObjectiveKind.ENGAGE
    || objectiveKind === ObjectiveKind.FOCUS
    || objectiveKind === ObjectiveKind.TUG;
  // Squad allocation owns the number and kind of committed attackers. Running a combat
  // doctrine for an overflow SCREEN/HOLD member used to replace that reserve objective with
  // FOCUS, allowing ordinary gunners to consume the attacker cap ahead of a specialist.
  if (!combatOrdered && doctrineId) brain.combatDoctrine.forget(member.id);
  // The doctrine runtime is part of a hull's think: on the phased schedule it advances on
  // the member's own stagger slot instead of every tick — the same per-hull cadence
  // the single think tick gave it. A combatant with no record yet still builds one now.
  let combatDoctrine = null;
  if (doctrineId && combatOrdered) {
    if (due || !priorDecision || !priorDecision.combatDoctrine) {
      const doctrinePerception = perceptionForWingOrderCombatDoctrine(perception, directive, freeze);
      const disabledNonlethalTarget = typeof brain.ports.sensors.disabledNonlethalTargetFor === 'function'
        ? brain.ports.sensors.disabledNonlethalTargetFor(member.id)
        : undefined;
      combatDoctrine = brain.combatDoctrine.update({
        tick,
        entityId: member.id,
        doctrineId,
        perception: doctrinePerception,
        directive,
        disabledNonlethalTargetId: disabledNonlethalTarget === undefined
          ? undefined
          : disabledNonlethalTarget && disabledNonlethalTarget.id,
      }, brain.freezeResults ? null : (priorDecision?.combatDoctrine ?? {}));
    } else {
      combatDoctrine = priorDecision.combatDoctrine;
    }
  }
  // Doctrine runtime records are rebuilt empty on load; the wounded-fallback latch is the
  // one piece that cannot re-derive, so it is mirrored into serialized ai state.
  if (combatDoctrine && member.data && member.data.ai) {
    if (combatDoctrine.fallbackSpent === true) member.data.ai.woundedFallbackSpent = true;
    else if (combatDoctrine.fallbackRearmed === true) member.data.ai.woundedFallbackSpent = false;
  }
  if (!due && priorDecision && !retreatOrdered
    && !doctrineDecisionChanged(priorDecision.combatDoctrine, combatDoctrine)
    && !enemyMindDecisionChanged(priorDecision.enemyMind || null, mind)) {
    return steerHeld(brain, tick, priorDecision, perception, squadDirective, combatDoctrine, mind, freeze, directive);
  }

  const effectiveDirective = applyDoctrineOrder(directive, combatDoctrine, mind, freeze);
  brain.lastDueMembers.add(member.id);
  const actionDefs = brain.ports.actions.list(member.id, brain._actionContext(tick, perception, effectiveDirective)) || [];
  const current = !brain.freezeResults && typeof brain.executor.current === 'function'
    ? brain.executor.current(member.id)
    : brain.executor.inspect(member.id);
  const selected = applyEnemyMindSelection(brain.selector.select({
    tick,
    entityId: member.id,
    perception,
    directive: effectiveDirective,
    actionDefs,
    current,
    combatDoctrine,
  }), mind);
  const behavior = brain.shapeBehavior(applyEnemyMindBehavior(
    brain.executor.update({ tick, entityId: member.id, selected, directive: effectiveDirective, perception }), mind, freeze), member.id);
  brain._applyFriendlySeparationTier(perception && perception.self);
  const request = brain.maneuver.plan({ tick, entityId: member.id, perception, behavior, directive: effectiveDirective });
  return freeze({
    entityId: member.id,
    squadId: squad.squadId,
    directive: effectiveDirective,
    action: behavior,
    maneuver: request,
    combatDoctrine,
    ...(mind ? { enemyMind: mind } : {}),
  });
}

function memberDirective(order, perception, mind, freeze) {
  return applyEnemyMindDirective(overrideDirectiveForWingOrder(order, perception, freeze), mind, freeze);
}

function steerHeld(brain, tick, prior, perception, squadDirective, doctrine, mind, freeze, directive) {
  const cached = retickDecision(prior, tick, doctrine);
  const mindAction = applyEnemyMindBehavior(cached.action, mind, freeze);
  const action = brain.shapeBehavior(mindAction, prior.entityId);
  const authored = action !== mindAction;
  if (!mind && !authored) {
    bindSteeringGoal(cached.maneuver, brain.maneuver);
    return cached;
  }
  directive ??= memberDirective(squadDirective, perception, mind, freeze);
  const order = applyDoctrineOrder(directive, doctrine, mind, freeze);
  brain._applyFriendlySeparationTier(perception.self);
  const request = mind?.ownManeuver || authored ? brain.maneuver.plan({
    tick, entityId: prior.entityId, perception, behavior: action, directive: order,
  }) : cached.maneuver;
  return updateSteering(cached, order, action, request, mind, freeze);
}

function applyDoctrineOrder(directive, doctrine, mind, freeze) {
  // The mind already shaped the wing order. Only a doctrine that actually rewrote it
  // needs the veto and steering override applied a second time.
  if (!doctrine) return directive;
  const order = overrideDirectiveForCombatDoctrine(directive, doctrine);
  return order === directive ? order : applyEnemyMindDirective(order, mind, freeze);
}

function updateSteering(decision, directive, action, maneuver, enemyMind, freeze) {
  // retickDecision already provided a writable live record; only snapshot callers need a copy.
  if (freeze === Object.freeze) return freeze({ ...decision, directive, action, maneuver, enemyMind });
  decision.directive = directive;
  decision.action = action;
  decision.maneuver = maneuver;
  decision.enemyMind = enemyMind;
  return decision;
}

function retickDecision(decision, tick, doctrine = decision && decision.combatDoctrine) {
  if (!decision || !decision.maneuver) return decision;
  const maneuver = retickManeuver(decision.maneuver, tick);
  const combatDoctrine = clearCachedDoctrineEdges(doctrine);
  if (maneuver === decision.maneuver && combatDoctrine === decision.combatDoctrine && decision.tick === tick) return decision;
  if (!Object.isFrozen(decision)) {
    decision.tick = tick;
    decision.maneuver = maneuver;
    decision.combatDoctrine = combatDoctrine;
    return decision;
  }
  return {
    ...decision,
    tick,
    maneuver,
    combatDoctrine,
  };
}

function doctrineDecisionChanged(previous, next) {
  if (!previous && !next) return false;
  if (!previous || !next) return true;
  return next.telegraphStarted === true
    || next.phaseChanged === true
    || previous.doctrineId !== next.doctrineId
    || previous.phase !== next.phase
    || previous.targetId !== next.targetId
    || previous.actionId !== next.actionId
    || previous.fireWindow !== next.fireWindow
    || previous.hunt !== next.hunt
    || previous.maneuverKind !== next.maneuverKind;
}

function clearCachedDoctrineEdges(doctrine) {
  if (!doctrine || (doctrine.telegraphStarted !== true && doctrine.phaseChanged !== true)) return doctrine;
  if (!Object.isFrozen(doctrine)) {
    doctrine.telegraphStarted = false;
    doctrine.phaseChanged = false;
    return doctrine;
  }
  return Object.freeze({ ...doctrine, telegraphStarted: false, phaseChanged: false });
}

function retickManeuver(request, tick) {
  if (!request || request.tick === tick) return request;
  if (!Object.isFrozen(request)) {
    request.tick = tick;
    return request;
  }
  const next = { ...request, tick };
  Object.defineProperty(next, NORMALIZED_THRUSTER_REQUEST_FLAG, { value: true });
  return next;
}
