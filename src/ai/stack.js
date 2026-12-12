import { applyEnemyMindBehavior, applyEnemyMindDirective, applyEnemyMindSelection,
  enemyMindDecisionChanged, enemyMindDirectiveInput } from './enemyMind/adapter.js';
import {
  AI_CONTRACT_VERSION,
  NORMALIZED_THRUSTER_REQUEST_FLAG,
  ObjectiveKind,
  TraceLayer,
  assertAIPorts,
  stableId,
} from './contracts.js';
import { EncounterDirector } from './director.js';
import { ManeuverPlanner, bindSteeringGoal } from './maneuver.js';
import { PerceptionMemory, aggregatePerceivedTelemetry } from './perception.js';
import { BehaviorExecutor, ShipUtilitySelector } from './shipDecision.js';
import { SquadCommander } from './squad.js';
import { ExplainabilityTrace } from './trace.js';
import { CombatDoctrineRuntime, normalizeCombatDoctrineId, overrideDirectiveForCombatDoctrine } from './combatDoctrine.js';
import { overrideDirectiveForWingOrder, perceptionForWingOrderCombatDoctrine } from './doctrine.js';
import { normalizeFactionBehaviorProfile } from './factionBehavior.js';
import { shouldOwnerThink } from '../core/activityScheduler.js';
import { TABLE_AI_AUTHORITY_WU } from '../render/tabletopPolicy.js';
import { getSimStepProfiler, nowNs } from '../core/simStepProfiler.js';

const NORMALIZED_ROSTER_FLAG = '__spacefaceNormalizedAIRoster';
const ROSTER_SIGNATURE_FLAG = '__spacefaceRosterSignature';
const DOCTRINE_REFRESH_TICKS = 3;

// CW-AI item 7 — fodder packs at ~60 WU, light/medium fly loose at ~90, heavy keeps the authored
// 118. ManeuverPlanner resolves its config once at construction, so the tier reaches the
// separation step through a live numeric cell the planner reads on every plan. A caller-supplied
// numeric radius still wins (the cell is only installed when the config omitted one).
const DEFAULT_FRIENDLY_SEPARATION_RADIUS = 118;
const FODDER_FRIENDLY_SEPARATION_RADIUS = 60;
const LOOSE_FRIENDLY_SEPARATION_RADIUS = 90;

/** The authored friendly-separation clearance for one thrown-body tier. */
export function friendlySeparationRadiusForTier(tier) {
  if (tier === 'fodder') return FODDER_FRIENDLY_SEPARATION_RADIUS;
  if (tier === 'light' || tier === 'medium') return LOOSE_FRIENDLY_SEPARATION_RADIUS;
  return DEFAULT_FRIENDLY_SEPARATION_RADIUS;
}

/**
 * Five-layer SG-06 tactical AI host.
 *
 * The host deliberately has no authoritative world object. Its only knowledge of ships, targets,
 * tethers, objectives, and hazards arrives through ports.sensors.frameFor() and PerceptionMemory.
 * Combat actions are enumerated and invoked exclusively through the SG-03 action port. Physical
 * control leaves through the SG-02 maneuver port as normalized force/torque requests.
 */
export class TacticalAIStack {
  constructor({ seed = 1, ports, config = {}, shapeBehavior = null } = {}) {
    this.seed = (Number(seed) >>> 0) || 1;
    this.ports = assertAIPorts(ports);
    // Authored owners may shape intent before the single physical planner computes motors.
    this.shapeBehavior = typeof shapeBehavior === 'function' ? shapeBehavior : (behavior) => behavior;
    this.enemyMind = this.ports.enemyMind || null;
    const traceConfig = config.trace === undefined ? { enabled: true, layers: ['behavior'], capacity: 512 } : (config.trace || {});
    this.trace = config.trace instanceof ExplainabilityTrace
      ? config.trace
      : new ExplainabilityTrace(traceConfig);
    this.freezeResults = config.freezeResults !== false;
    const activeTrace = this.trace && this.trace.enabled ? this.trace : null;
    this.memory = new PerceptionMemory({ ...(config.perception || {}), trace: traceForLayer(activeTrace, TraceLayer.PERCEPTION), freezeResults: this.freezeResults });
    this.director = new EncounterDirector({
      config: { ...(config.director || {}), freezeResults: this.freezeResults },
      trace: traceForLayer(activeTrace, TraceLayer.DIRECTOR),
      encounterPort: this.ports.encounter || null,
    });
    this.commander = new SquadCommander({ seed: this.seed, trace: traceForLayer(activeTrace, TraceLayer.SQUAD), config: { ...(config.squad || {}), freezeResults: this.freezeResults } });
    this.selector = new ShipUtilitySelector({ trace: traceForLayer(activeTrace, TraceLayer.UTILITY), config: { ...(config.utility || {}), freezeResults: this.freezeResults } });
    this.executor = new BehaviorExecutor({ actionPort: this.ports.actions, trace: traceForLayer(activeTrace, TraceLayer.BEHAVIOR), config: { ...(config.behavior || {}), freezeResults: this.freezeResults } });
    const maneuverConfig = { ...(config.maneuver || {}) };
    const configuredSeparation = Number(config.maneuver && config.maneuver.friendlySeparationRadius);
    this.friendlySeparationCell = Number.isFinite(configuredSeparation)
      ? null : { value: DEFAULT_FRIENDLY_SEPARATION_RADIUS, valueOf() { return this.value; } };
    if (this.friendlySeparationCell) maneuverConfig.friendlySeparationRadius = this.friendlySeparationCell;
    this.maneuver = new ManeuverPlanner({ seed: this.seed, trace: traceForLayer(activeTrace, TraceLayer.MANEUVER), config: maneuverConfig });
    this.combatDoctrine = new CombatDoctrineRuntime({ seed: this.seed });
    const runtimeConfig = config.runtime && typeof config.runtime === 'object' ? config.runtime : {};
    this.memberBatchSize = normalizeOptionalPositiveInt(runtimeConfig.memberBatchSize);
    this.memberBatchTargetTicks = normalizePositiveInt(runtimeConfig.memberBatchTargetTicks, 1);
    this.memberBatchSpreadTicks = normalizePositiveInt(runtimeConfig.memberBatchSpreadTicks, 1);
    this.memberBatchEnabled = !!this.memberBatchSize || this.memberBatchTargetTicks > 1;
    this.memberCursor = 0;
    this.refreshFromTick = 0;
    // The system calls update() every fixed tick and each hull's full think lands only on its
    // stagger slot — the refresh window is then a single tick, which is exactly the schedule the
    // stagger was written for.
    this.thinkPeriodTicks = normalizePositiveInt(runtimeConfig.decisionIntervalTicks, 1);
    // The per-hull refresh slot follows the think interval (id % 6 at the production 6-tick
    // interval: 10 Hz decisions, steering still every step), and the non-doctrine member batch
    // spreads over the same period. A stack pinned at or below the legacy 3-tick slot keeps it.
    this.refreshPeriodTicks = Math.max(DOCTRINE_REFRESH_TICKS, this.thinkPeriodTicks);
    if (this.memberBatchSpreadTicks > 1) {
      this.memberBatchSpreadTicks = Math.max(this.memberBatchSpreadTicks, this.refreshPeriodTicks);
    }
    // The three call-paced thinkers keep the legacy 3-tick period so their call-count windows
    // hold in seconds:
    // - the encounter director steps phaseTick, its cooldowns, the pressure ramp and the breather
    //   counters once per call against call-count windows (buildMinTicks 180, peakMaxTicks 420,
    //   reinforcementCooldownTicks 240...); at 6 every window would take twice as long;
    // - the squad commander slews formationHeading by formationTurnPerTick once per call;
    // - the enemy mind caps its utility thinks at maxThinksPerUpdate per call and checks reflexes
    //   once per call.
    this.pacedPeriodTicks = Math.min(this.thinkPeriodTicks, DOCTRINE_REFRESH_TICKS);
    // At 60 Hz the three call-paced systems still update twice in a six-tick
    // decision window. Stagger the expensive work after the initial command.
    this.phaseOwners = this.thinkPeriodTicks >= 6;
    // The director paces in calls (phaseTick++, cooldowns--), so it stays on the think interval
    // even when the stack is called every tick; between its updates the last result stands.
    this.lastDirectorTick = -Infinity;
    this.lastDirectorResult = null;
    this.lastTelemetry = null;
    // The enemy mind is likewise a think system: it used to see one call per interval, so on the
    // phased schedule it updates on the same interval and its last plan map stands between calls.
    this.lastMindTick = -Infinity;
    this.lastMindPlans = null;
    // The squad commander is the third call-paced thinker: formationHeading slews by
    // formationTurnPerTick once per update(), so it holds the same think interval and each
    // squad's last record stands on the ticks in between.
    this.lastCommanderTick = -Infinity;
    this.lastSquadResults = new Map();
    // The member set that ran the full think pipeline on the most recent update — the system
    // layer reads it to keep think-tick side effects on the same per-hull cadence.
    this.lastDueMembers = new Set();
    // Hull-level urgent thinks: a hit (or an inbound projectile warning) asks the member's full
    // think to run on the next tick instead of waiting for its cohort slot. Consumed on use.
    this.requestedThinkIds = new Set();
    this.perceptionCache = new Map();
    this.lastDecisionByEntity = new Map();
    this.perceptionsByEntityScratch = new Map();
    this.orderedMemberScratch = [];
    this.refreshMemberIdsScratch = [];
    this.liveSensorBatchOptions = { ephemeral: true };
    this.seenMemberScratch = new Set();
    this.activeMemberScratch = new Set();
    this.resultSquadsScratch = [];
    this.resultDecisionsScratch = [];
    this.actionContextScratch = { tick: 0, perception: null, directive: null };
    this.liveSquadScratch = new Set();
    this.liveEntityScratch = new Set();
    this.squadSignatures = new Map();
    this.entitySquad = new Map();
    this.lastTick = -1;
    this.lastResult = null;
  }

  _applyFriendlySeparationTier(self) {
    if (!this.friendlySeparationCell) return;
    this.friendlySeparationCell.value = friendlySeparationRadiusForTier(self && self.bodyDodgeTier);
  }

  update(tick, authoredEncounter = {}) {
    if (!Number.isInteger(tick) || tick < 0) throw new RangeError('AI tick must be a non-negative integer');
    if (tick <= this.lastTick) throw new RangeError(`AI tick must advance monotonically (last=${this.lastTick}, next=${tick})`);
    // The refresh window is every tick since the previous think (just this tick on the first
    // one), so a 20 Hz stack still honours each hull's id bucket. A hull whose stagger slot fell
    // inside it is due now.
    this.refreshFromTick = this.lastTick >= 0 ? this.lastTick + 1 : tick;
    this.lastTick = tick;
    // A decision interval above one tick spreads the full think across the roster: an off-slot
    // member replays its last decision while the roster works through the interval.
    const phasedThink = this.thinkPeriodTicks > 1;
    const profiler = getSimStepProfiler();
    const profiling = profiler.active;
    let phaseStart = profiling ? nowNs() : 0;

    const rosterSource = !this.freezeResults && typeof this.ports.roster.liveListSquads === 'function'
      ? this.ports.roster.liveListSquads(tick)
      : this.ports.roster.listSquads(tick);
    const roster = normalizeRoster(rosterSource, this.freezeResults);
    const orderedMembers = this._syncRoster(roster);

    // Urgent think requests (hits, inbound warnings) are consumed once per tick into a snapshot
    // so the perception refresh and the think-due evaluation below agree on who is urgent.
    if (this._urgentTick !== tick) {
      this._urgentTick = tick;
      this._urgentSet = this.requestedThinkIds.size ? new Set(this.requestedThinkIds) : null;
      this.requestedThinkIds.clear();
    }
    const urgentThisTick = this._urgentSet;
    const perceptionsByEntity = this.perceptionsByEntityScratch;
    perceptionsByEntity.clear();
    const activeMembers = this.memberBatchEnabled ? this._activeDecisionMembers(orderedMembers, tick) : null;
    // Combat members beyond FAR_DOCTRINE_WU of the player refresh perception/doctrine at half rate
    // (decisions are replayed from cache in between), staggered by id so the load stays flat.
    const farOrigin = this.memberBatchEnabled ? this._farOrigin() : null;
    if (profiling) {
      profiler.record('tacticalAI.stack.roster', nowNs() - phaseStart);
      phaseStart = nowNs();
    }
    // Classify once. Both the sensor and the action selector must see a hit
    // interrupt, including when a non-batched sensor supplies the observation.
    const refreshIds = this.refreshMemberIdsScratch;
    refreshIds.length = 0;
    const dueMembers = this.lastDueMembers;
    dueMembers.clear();
    for (const member of orderedMembers) {
      if (!this.memberBatchEnabled || !this.perceptionCache.has(member.id)
        || urgentThisTick?.has(member.id)
        || memberRefreshDue(member, tick, activeMembers, farOrigin, this.refreshFromTick, this.refreshPeriodTicks)) {
        refreshIds.push(member.id);
        dueMembers.add(member.id);
      }
    }
    const liveFrames = !this.freezeResults && typeof this.ports.sensors.liveFramesFor === 'function'
      ? this.ports.sensors.liveFramesFor(refreshIds, tick, this.liveSensorBatchOptions) : null;
    if (profiling) {
      profiler.record('tacticalAI.stack.sensorBatch', nowNs() - phaseStart);
      phaseStart = nowNs();
    }
    for (let index = 0; index < orderedMembers.length; index++) {
      const member = orderedMembers[index];
      let perception = this.memberBatchEnabled ? this.perceptionCache.get(member.id) : null;
      if (dueMembers.has(member.id)) {
        const frame = liveFrames && liveFrames.has(member.id)
          ? liveFrames.get(member.id)
          : !this.freezeResults && typeof this.ports.sensors.liveFrameFor === 'function'
            ? this.ports.sensors.liveFrameFor(member.id, tick)
          : this.ports.sensors.frameFor(member.id, tick);
        perception = this.memory.observe(member.id, frame, tick);
        if (this.memberBatchEnabled) this.perceptionCache.set(member.id, perception);
      }
      perceptionsByEntity.set(member.id, perception);
    }
    if (profiling) {
      profiler.record('tacticalAI.stack.observe', nowNs() - phaseStart);
      phaseStart = nowNs();
    }

    const freeze = this.freezeResults ? Object.freeze : identity;
    // Director + its telemetry input stay on the think interval even when the stack is called
    // every tick: both pace in calls, not ticks. With the legacy call cadence (one update per
    // interval) the gate is always open, so this is the same schedule in both modes. Under lean
    // the director keeps the legacy 3-tick period (pacedPeriodTicks) so its tempo holds.
    if (this.lastDirectorResult == null || this._ownerDue(tick, this.lastDirectorTick, 1)) {
      this.lastTelemetry = aggregatePerceivedTelemetry(perceptionsByEntity.values(), freeze);
      this.lastDirectorResult = this.director.update(tick, this.lastTelemetry, authoredEncounter || {});
      this.lastDirectorTick = tick;
    }
    const telemetry = this.lastTelemetry;
    const director = this.lastDirectorResult;
    const squads = this.freezeResults ? [] : this.resultSquadsScratch;
    const decisions = this.freezeResults ? [] : this.resultDecisionsScratch;
    squads.length = 0;
    decisions.length = 0;

    // The commander paces in calls like the director and mind, so it advances on the think
    // interval only; on the ticks between, each squad's last record stands — the same
    // directives the legacy inter-think cadence replayed.
    const commanderDue = this._ownerDue(tick, this.lastCommanderTick, 2);
    if (commanderDue) this.lastCommanderTick = tick;
    // Freeze the command/perception boundary before any pilot acts. Enemy Mind exchanges only
    // delayed self-reports; it never receives the director, action port or authoritative world.
    let preparedSquads = null;
    let mindPlans = this.lastMindPlans;
    if (this.enemyMind && this._ownerDue(tick, this.lastMindTick, 0)) {
      preparedSquads = new Map();
      const directivesByEntity = new Map();
      for (const squadDef of roster) {
        const result = this._squadResult(squadDef, tick, perceptionsByEntity, director, commanderDue);
        preparedSquads.set(squadDef.id, result);
        for (const member of squadDef.members) {
          const perception = perceptionsByEntity.get(member.id);
          const directive = result.directives.get(member.id);
          if (perception && directive) directivesByEntity.set(member.id, enemyMindDirectiveInput(
            overrideDirectiveForWingOrder(directive, perception, freeze), perception));
        }
      }
      mindPlans = this.lastMindPlans = this.enemyMind.update({ tick, roster, perceptionsByEntity, directivesByEntity });
      this.lastMindTick = tick;
    }
    if (profiling) {
      profiler.record('tacticalAI.stack.directorAndMind', nowNs() - phaseStart);
      phaseStart = nowNs();
    }

    for (const squadDef of roster) {
      const squadResult = preparedSquads ? preparedSquads.get(squadDef.id)
        : this._squadResult(squadDef, tick, perceptionsByEntity, director, commanderDue);
      squads.push(freeze({
        squadId: squadResult.squadId,
        tick: squadResult.tick,
        tactic: squadResult.tactic,
        focusTargetId: squadResult.focusTargetId,
        directives: freeze([...squadResult.directives.values()]),
      }));
      for (const member of squadDef.members) {
        let priorDecision = this.lastDecisionByEntity.get(member.id);
        const due = dueMembers.has(member.id);
        // Phased schedule: an off-slot member keeps its last decision — selection, doctrine and
        // squad orders wait for the member's own slot. Steering does not wait: an ordinary hull's
        // cached maneuver carries its plan's steering goal and the maneuver port's steering motor
        // flies it from the live pose on this step (src/ai/steeringMotor.js). Behavior a shaper
        // changes between plans (the opening Dart's live lesson, freight and burns that track a
        // moving load) re-plans on the live picture, because its point is the authored input, not
        // the last decision. A member with no decision to replay — a fresh spawn — falls through
        // and thinks immediately, off-slot.
        if (phasedThink && !due && priorDecision != null) {
          let cached = retickDecision(priorDecision, tick, priorDecision.combatDoctrine);
          const cachedPerception = perceptionsByEntity.get(member.id);
          const squadDirective = squadResult.directives.get(member.id);
          const mind = cachedPerception && cachedPerception.self && cachedPerception.self.swarmHunt === true
            ? null
            : (mindPlans && mindPlans.get(member.id) || null);
          const mindAction = applyEnemyMindBehavior(cached.action, mind, freeze);
          const authoredAction = this.shapeBehavior(mindAction, member.id);
          const authoredManeuver = authoredAction !== mindAction;
          if (cachedPerception && squadDirective && (mind || authoredManeuver)) {
            const combatDoctrine = priorDecision.combatDoctrine || null;
            const directive = applyEnemyMindDirective(
              overrideDirectiveForWingOrder(squadDirective, cachedPerception, freeze), mind, freeze);
            const effectiveDirective = applyEnemyMindDirective(
              combatDoctrine ? overrideDirectiveForCombatDoctrine(directive, combatDoctrine) : directive, mind, freeze);
            // Keep tactical waypoints live without re-running action selection. This is motor
            // control, not another utility think; the accepted action and its gates stay intact.
            this._applyFriendlySeparationTier(cachedPerception && cachedPerception.self);
            const request = mind?.ownManeuver || authoredManeuver ? this.maneuver.plan({
              tick, entityId: member.id, perception: cachedPerception, behavior: authoredAction, directive: effectiveDirective,
            }) : cached.maneuver;
            cached = freeze({ ...cached, directive: effectiveDirective, action: authoredAction, maneuver: request, enemyMind: mind });
            this.lastDecisionByEntity.set(member.id, cached);
          } else {
            // A goal restored from a save is re-bound to this planner.
            bindSteeringGoal(cached.maneuver, this.maneuver);
          }
          this.ports.maneuver.request(cached.maneuver);
          decisions.push(cached);
          continue;
        }
        const perception = perceptionsByEntity.get(member.id);
        const squadDirective = squadResult.directives.get(member.id);
        if (!perception || !squadDirective) continue;
        // S11: the wave owner's hunt order is an authoritative ATTACK_RUN. The Enemy Mind is an
        // advisory pilot layer and must not re-point the hull's locomotion to a waypoint or a
        // hold while the order is bringing the last few hostiles to the pilot.
        const mind = perception.self && perception.self.swarmHunt === true
          ? null
          : (mindPlans && mindPlans.get(member.id) || null);
        const directive = applyEnemyMindDirective(
          overrideDirectiveForWingOrder(squadDirective, perception, freeze), mind, freeze);
        const doctrineId = normalizeCombatDoctrineId(directive.combatDoctrineId, perception.self && perception.self.combatDoctrineId);
        const retreatOrdered = directive.objective && directive.objective.kind === ObjectiveKind.RETREAT;
        const objectiveKind = directive.objective && directive.objective.kind;
        const combatOrdered = objectiveKind === ObjectiveKind.ENGAGE
          || objectiveKind === ObjectiveKind.FOCUS
          || objectiveKind === ObjectiveKind.TUG;
        // Squad allocation owns the number and kind of committed attackers. Running a combat
        // doctrine for an overflow SCREEN/HOLD member used to replace that reserve objective with
        // FOCUS, allowing ordinary gunners to consume the attacker cap ahead of a specialist.
        if (!combatOrdered && doctrineId) this.combatDoctrine.forget(member.id);
        // The doctrine runtime is part of a hull's think: on the phased schedule it advances on
        // the member's own stagger slot instead of every stack call — the same per-hull cadence
        // the single think tick gave it. A combatant with no record yet still builds one now.
        let combatDoctrine = null;
        if (doctrineId && combatOrdered) {
          if (due || !priorDecision || !priorDecision.combatDoctrine) {
            const doctrinePerception = perceptionForWingOrderCombatDoctrine(perception, directive, freeze);
            const disabledNonlethalTarget = typeof this.ports.sensors.disabledNonlethalTargetFor === 'function'
              ? this.ports.sensors.disabledNonlethalTargetFor(member.id)
              : undefined;
            combatDoctrine = this.combatDoctrine.update({
              tick,
              entityId: member.id,
              doctrineId,
              perception: doctrinePerception,
              directive,
              disabledNonlethalTargetId: disabledNonlethalTarget === undefined
                ? undefined
                : disabledNonlethalTarget && disabledNonlethalTarget.id,
            });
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
        const effectiveDirective = applyEnemyMindDirective(
          combatDoctrine ? overrideDirectiveForCombatDoctrine(directive, combatDoctrine) : directive, mind, freeze);
        if (this.memberBatchEnabled && !retreatOrdered && !due
          && priorDecision && !doctrineDecisionChanged(priorDecision.combatDoctrine, combatDoctrine)
          && !enemyMindDecisionChanged(priorDecision.enemyMind || null, mind)) {
          let cached = retickDecision(priorDecision, tick, combatDoctrine);
          if (!phasedThink) {
            const mindAction = applyEnemyMindBehavior(cached.action, mind, freeze);
            const authoredAction = this.shapeBehavior(mindAction, member.id);
            const authoredManeuver = authoredAction !== mindAction;
            if (mind || authoredManeuver) {
              // Keep tactical waypoints live without re-running action selection. This is motor
              // control, not another utility think; the accepted action and its gates stay intact.
              const action = authoredAction;
              this._applyFriendlySeparationTier(perception && perception.self);
              const request = mind?.ownManeuver || authoredManeuver ? this.maneuver.plan({
                tick, entityId: member.id, perception, behavior: action, directive: effectiveDirective,
              }) : cached.maneuver;
              cached = freeze({ ...cached, directive: effectiveDirective, action, maneuver: request, enemyMind: mind });
              this.lastDecisionByEntity.set(member.id, cached);
            }
          }
          this.ports.maneuver.request(cached.maneuver);
          decisions.push(cached);
          continue;
        }
        this.lastDueMembers.add(member.id);
        const actionDefs = this.ports.actions.list(member.id, this._actionContext(tick, perception, effectiveDirective)) || [];
        const current = !this.freezeResults && typeof this.executor.current === 'function'
          ? this.executor.current(member.id)
          : this.executor.inspect(member.id);
        const selected = applyEnemyMindSelection(this.selector.select({
          tick,
          entityId: member.id,
          perception,
          directive: effectiveDirective,
          actionDefs,
          current,
          combatDoctrine,
        }), mind);
        const behavior = this.shapeBehavior(applyEnemyMindBehavior(
          this.executor.update({ tick, entityId: member.id, selected, directive: effectiveDirective, perception }), mind, freeze), member.id);
        this._applyFriendlySeparationTier(perception && perception.self);
        const request = this.maneuver.plan({ tick, entityId: member.id, perception, behavior, directive: effectiveDirective });
        this.ports.maneuver.request(request);
        const decision = freeze({
          entityId: member.id,
          squadId: squadDef.id,
          directive: effectiveDirective,
          action: behavior,
          maneuver: request,
          combatDoctrine,
          ...(mind ? { enemyMind: mind } : {}),
        });
        if (this.memberBatchEnabled || mind) this.lastDecisionByEntity.set(member.id, decision);
        decisions.push(decision);
      }
    }

    const resultSquads = this.freezeResults ? squads.slice() : squads;
    const resultDecisions = this.freezeResults ? sortRosterRows(decisions, true) : decisions;
    const result = freeze({
      version: AI_CONTRACT_VERSION,
      tick,
      director,
      telemetry,
      squads: freeze(resultSquads),
      decisions: freeze(resultDecisions),
    });
    this.lastResult = result;
    if (profiling) profiler.record('tacticalAI.stack.decisionsAndManeuvers', nowNs() - phaseStart);
    return result;
  }

  inspect(query = {}) {
    const entityId = query.entityId;
    const squadId = query.squadId;
    const traceQuery = query.trace || {};
    return Object.freeze({
      version: AI_CONTRACT_VERSION,
      tick: this.lastTick,
      dependencyContract: Object.freeze({
        sensors: 'sensor frames only',
        actions: 'SG-03 ActionDef port only',
        maneuver: 'SG-02 physical request port only',
      }),
      director: this.director.inspect(),
      squads: squadId == null ? this.commander.inspect() : this.commander.inspect(squadId),
      perception: entityId == null ? this.memory.inspect() : this.memory.inspect(entityId),
      behavior: entityId == null ? this.executor.inspect() : this.executor.inspect(entityId),
      maneuver: entityId == null ? this.maneuver.inspect() : this.maneuver.inspect(entityId),
      combatDoctrine: this.combatDoctrine.inspect(entityId),
      enemyMind: this.enemyMind ? this.enemyMind.inspect(entityId ?? null) : null,
      trace: this.trace.query({
        ...traceQuery,
        entityId: entityId === undefined ? traceQuery.entityId : entityId,
        squadId: squadId === undefined ? traceQuery.squadId : squadId,
      }),
      lastResult: this.lastResult,
    });
  }

  /** Ask for the member's full think on the next stack update regardless of its cohort slot —
   * the receipt a hit or an inbound projectile owes the victim (deterministic: the events that
   * request it are sim-ordered). No-op for members the roster does not carry. */
  requestThink(entityId) {
    if (entityId == null) return;
    this.requestedThinkIds.add(entityId);
  }

  forgetEntity(entityId) {
    this.memory.forgetEntity(entityId);
    this.requestedThinkIds.delete(entityId);
    this.executor.forget(entityId);
    this.maneuver.forget(entityId);
    this.combatDoctrine.forget(entityId);
    if (this.enemyMind) this.enemyMind.forget(entityId);
    if (typeof this.ports.actions.forget === 'function') this.ports.actions.forget(entityId);
    this.perceptionCache.delete(entityId);
    this.lastDecisionByEntity.delete(entityId);
    this.entitySquad.delete(entityId);
  }

  _farOrigin() {
    const player = this.ports && this.ports.world && typeof this.ports.world.player === 'function'
      ? this.ports.world.player()
      : null;
    if (player && player.pos && Number.isFinite(player.pos.x) && Number.isFinite(player.pos.z)) return player.pos;
    // Production has no world port, so the far rule reads the pilot's position through the
    // system's farOrigin port.
    if (this.ports && typeof this.ports.farOrigin === 'function') {
      const pos = this.ports.farOrigin();
      return pos && Number.isFinite(pos.x) && Number.isFinite(pos.z) ? pos : null;
    }
    return null;
  }

  _ownerDue(tick, last, phase) {
    const period = this.pacedPeriodTicks;
    if (!this.phaseOwners || phase === 0) return tick - last >= period;
    // Keep Enemy Mind on its original clock (the only owner that samples the
    // run's RNG). Offset the others from that clock even if the run starts at 1.
    if (last === -Infinity) return true;
    const anchor = this.lastMindTick === -Infinity ? 0 : this.lastMindTick;
    const slot = anchor + phase;
    return Math.floor((tick - slot) / period) > Math.floor((last - slot) / period);
  }

  _activeDecisionMembers(orderedMembers, tick) {
    const selected = this.activeMemberScratch;
    selected.clear();
    const count = orderedMembers.length;
    if (count === 0) {
      this.memberCursor = 0;
      return selected;
    }
    const configured = this.memberBatchSize || Math.ceil(count / this.memberBatchTargetTicks);
    const batchSize = Math.max(1, Math.min(count, configured));
    if (this.memberBatchSpreadTicks > 1 && this.memberBatchSize) {
      // Walk every tick since the last think (at most one full spread window), so a stack that
      // thinks every third tick still selects one member per elapsed phase and advances the
      // cursor once per window, exactly as the per-tick schedule would have.
      const spread = this.memberBatchSpreadTicks;
      const from = this.refreshFromTick < tick ? Math.max(this.refreshFromTick, tick - spread + 1) : tick;
      for (let t = from; t <= tick; t++) {
        const phase = t % spread;
        // The window's batch is spread evenly over its phases (member k on phase
        // floor(k * spread / batchSize): one every second tick at 3 over 6), so the load stays
        // flat instead of piling onto the window's first phases.
        for (let k = 0; k < batchSize; k++) {
          if (Math.floor((k * spread) / batchSize) === phase) {
            selected.add(orderedMembers[(this.memberCursor + k) % count].id);
          }
        }
        if (phase === spread - 1) {
          this.memberCursor = (this.memberCursor + batchSize) % count;
        }
      }
      return this._sleepInactiveMembers(selected, orderedMembers, tick);
    }
    if (batchSize >= count) {
      this.memberCursor = 0;
      for (const member of orderedMembers) selected.add(member.id);
      return this._sleepInactiveMembers(selected, orderedMembers, tick);
    }
    for (let offset = 0; offset < batchSize; offset++) {
      selected.add(orderedMembers[(this.memberCursor + offset) % count].id);
    }
    this.memberCursor = (this.memberCursor + batchSize) % count;
    // Urgent thinks — a hit landing on the hull, an inbound projectile warning — join the
    // selection on top of the rotation exactly once, so the victim's full think runs on this
    // tick instead of whenever its cohort slot would have come up.
    if (this._urgentSet && this._urgentSet.size) {
      for (const member of orderedMembers) {
        if (this._urgentSet.has(member.id)) selected.add(member.id);
      }
    }
    this._sleepInactiveMembers(selected, orderedMembers, tick);
    return selected;
  }

  _sleepInactiveMembers(selected, orderedMembers, tick) {
    const player = this.ports && this.ports.world && typeof this.ports.world.player === 'function'
      ? this.ports.world.player()
      : null;
    const fallbackOrigin = player && player.pos ? player.pos : null;
    const fallbackPlayerId = player && player.id;
    const fallbackPlayerTeam = player && player.team;
    for (const member of orderedMembers) {
      if (!selected.has(member.id)) continue;
      const playerId = member.playerId ?? fallbackPlayerId;
      const playerTeam = member.playerTeam ?? fallbackPlayerTeam;
      const owner = {
        id: member.id,
        isPlayer: member.id === playerId,
        team: member.team,
        alive: member.alive !== false,
        pos: member.pos || (member.self && member.self.pos) || null,
        ai: { combatant: !!member.combatDoctrineId, passive: member.passive === true },
        activity: member.activity || null,
      };
      if (!shouldOwnerThink(tick, owner, {
        playerId,
        playerTeam,
        origin: member.authorityOrigin || fallbackOrigin,
        authorityRadius: finitePositive(member.authorityRadius, TABLE_AI_AUTHORITY_WU),
        sleepPeriodTicks: 8,
        activePeriodTicks: 1,
        nearPeriodTicks: 1,
      })) {
        selected.delete(member.id);
      }
    }
    return selected;
  }

  _actionContext(tick, perception, directive) {
    if (this.freezeResults) return Object.freeze({ tick, perception, directive });
    const context = this.actionContextScratch;
    context.tick = tick;
    context.perception = perception;
    context.directive = directive;
    return context;
  }

  // Think-interval squad record. On a due tick every squad re-runs the commander; between those
  // ticks the cached record stands. A squad with no record (registered mid-interval) still gets
  // its first update now — without touching the shared cadence mark.
  _squadResult(squadDef, tick, perceptionsByEntity, director, due) {
    let result = due ? null : this.lastSquadResults.get(squadDef.id) || null;
    if (!result) result = this.commander.update(squadDef.id, tick, perceptionsByEntity, director);
    this.lastSquadResults.set(squadDef.id, result);
    return result;
  }

  _syncRoster(roster) {
    const liveSquads = this.liveSquadScratch;
    const liveEntities = this.liveEntityScratch;
    const ordered = this.orderedMemberScratch;
    ordered.length = 0;
    liveSquads.clear();
    liveEntities.clear();

    // Production roster entries already carry exact signatures. When both membership maps still
    // match, avoid re-registering every entity on every tactical decision. Validate duplicates and
    // stale map entries before returning so the fast path preserves the full sync's fail-closed
    // behavior for malformed or changed rosters.
    const normalized = roster[NORMALIZED_ROSTER_FLAG] === true;
    let stable = normalized && roster.length === this.squadSignatures.size;
    if (stable) {
      rosterLoop: for (const squad of roster) {
        const signature = squad && squad[ROSTER_SIGNATURE_FLAG];
        if (liveSquads.has(squad.id)
          || typeof signature !== 'string'
          || this.squadSignatures.get(squad.id) !== signature) {
          stable = false;
          break;
        }
        liveSquads.add(squad.id);
        for (const member of squad.members) {
          if (liveEntities.has(member.id) || this.entitySquad.get(member.id) !== squad.id) {
            stable = false;
            break rosterLoop;
          }
          liveEntities.add(member.id);
          ordered.push(member);
        }
      }
      // Membership was validated in sensor order already. Reuse it instead of
      // walking the same roster into a second set of stringified ids.
      if (stable && liveEntities.size === this.entitySquad.size) return ordered;
    }

    liveSquads.clear();
    liveEntities.clear();
    for (const squad of roster) {
      liveSquads.add(squad.id);
      const signature = rosterSignature(squad);
      if (this.squadSignatures.get(squad.id) !== signature) {
        if (this.squadSignatures.has(squad.id)) {
          this.commander.unregisterSquad(squad.id);
          this.lastSquadResults.delete(squad.id);
        }
        this.commander.registerSquad(squad);
        this.squadSignatures.set(squad.id, signature);
      }
      for (const member of squad.members) {
        if (liveEntities.has(member.id)) throw new Error(`AI entity ${member.id} appears in more than one squad`);
        liveEntities.add(member.id);
        this.entitySquad.set(member.id, squad.id);
      }
    }
    for (const squadId of [...this.squadSignatures.keys()]) {
      if (liveSquads.has(squadId)) continue;
      this.commander.unregisterSquad(squadId);
      this.squadSignatures.delete(squadId);
      this.lastSquadResults.delete(squadId);
    }
    for (const entityId of [...this.entitySquad.keys()]) {
      if (!liveEntities.has(entityId)) this.forgetEntity(entityId);
    }
    return uniqueMembers(roster, normalized, ordered, this.seenMemberScratch);
  }
}

function normalizeRoster(value, freezeResults = true) {
  if (!Array.isArray(value)) throw new TypeError('ports.roster.listSquads() must return an array');
  if (value[NORMALIZED_ROSTER_FLAG] === true) return value;
  const freeze = freezeResults ? Object.freeze : identity;
  const squads = value.map((squad, squadIndex) => {
    if (!squad || squad.id == null) throw new TypeError(`squad ${squadIndex} requires id`);
    if (!Array.isArray(squad.members) || squad.members.length === 0) throw new TypeError(`squad ${squad.id} requires members`);
    const members = squad.members.map((member, memberIndex) => {
      const normalized = (member != null && typeof member === 'object') ? member : { id: member };
      if (normalized.id == null) throw new TypeError(`squad ${squad.id} member ${memberIndex} requires id`);
      return freeze({
        id: normalized.id,
        preferredRole: normalized.preferredRole || null,
        capabilities: freeze(Array.isArray(normalized.capabilities) ? [...new Set(normalized.capabilities)].sort() : []),
        combatDoctrineId: normalizeCombatDoctrineId(normalized.combatDoctrineId),
        factionBehavior: normalizeFactionBehaviorProfile(normalized.factionBehavior),
        team: normalized.team,
        alive: normalized.alive !== false,
        pos: normalized.pos || null,
        passive: normalized.passive === true,
        playerId: normalized.playerId,
        playerTeam: normalized.playerTeam,
        authorityOrigin: normalized.authorityOrigin || null,
        authorityRadius: finitePositive(normalized.authorityRadius, TABLE_AI_AUTHORITY_WU),
        activity: normalized.activity || null,
      });
    });
    return freeze({
      id: squad.id,
      doctrine: squad.doctrine || 'balanced',
      faction: squad.faction || 'unknown',
      formation: squad.formation || 'wedge',
      formationSpacing: finitePositive(squad.formationSpacing, 72),
      formationBound: finitePositive(squad.formationBound, 170),
      factionBehavior: normalizeFactionBehaviorProfile(squad.factionBehavior),
      members: freeze(members),
    });
  });
  return sortRosterRows(squads);
}

function uniqueMembers(roster, alreadySorted = false, out = null, seen = null) {
  const members = out || [];
  const seenIds = seen || new Set();
  const keys = alreadySorted ? null : new Map();
  members.length = 0;
  seenIds.clear();
  for (const squad of roster) {
    for (const member of squad.members) {
      const key = stableId(member.id);
      if (seenIds.has(key)) continue;
      seenIds.add(key);
      keys?.set(member, key);
      members.push(member);
    }
  }
  return alreadySorted ? members : sortRosterRows(members, false, keys);
}

function rosterSignature(squad) {
  if (squad && typeof squad === 'object' && typeof squad[ROSTER_SIGNATURE_FLAG] === 'string') return squad[ROSTER_SIGNATURE_FLAG];
  return JSON.stringify({
    id: squad.id,
    doctrine: squad.doctrine,
    faction: squad.faction,
    formation: squad.formation,
    formationSpacing: squad.formationSpacing,
    formationBound: squad.formationBound,
    members: squad.members.map((member) => ({
      id: stableId(member.id),
      preferredRole: member.preferredRole,
      capabilities: member.capabilities,
      combatDoctrineId: member.combatDoctrineId,
      factionBehavior: member.factionBehavior,
    })),
  });
}

function finitePositive(value, fallback) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function identity(value) {
  return value;
}

function sortRosterRows(rows, decisions = false, keys = null) {
  if (rows.length < 2) return rows;
  if (!keys) {
    keys = new Map();
    for (const row of rows) keys.set(row, stableId(decisions ? row?.entityId : row.id));
  }
  return rows.sort((a, b) => {
    const ak = keys.get(a), bk = keys.get(b);
    // Roster ports use locale order. Frozen decision records use code-unit order.
    return decisions ? (ak < bk ? -1 : ak > bk ? 1 : 0) : ak.localeCompare(bk);
  });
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

const FAR_DOCTRINE_WU = 1200;
const FAR_DOCTRINE_WU_SQ = FAR_DOCTRINE_WU * FAR_DOCTRINE_WU;

function doctrineRefreshDue(member, tick, farOrigin = null, fromTick = tick, period = DOCTRINE_REFRESH_TICKS) {
  const id = member.id;
  let bucket = 0;
  if (typeof id === 'number' && Number.isFinite(id)) {
    bucket = Math.abs(Math.floor(id)) % period;
  } else {
    const text = stableId(id);
    let hash = 2166136261;
    for (let index = 0; index < text.length; index++) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    bucket = hash % period;
  }
  let far = false;
  if (farOrigin) {
    const pos = member.pos || (member.self && member.self.pos);
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
      const dx = pos.x - farOrigin.x, dz = pos.z - farOrigin.z;
      far = dx * dx + dz * dz > FAR_DOCTRINE_WU_SQ;
    }
  }
  // Due when this hull's slot tick (tick % period === bucket, and for a far hull only on
  // alternate two-period windows) fell anywhere in (last think, this think]. A stack that thinks
  // every tick sees a one-tick window, which is exactly the original per-tick test. The period
  // is 3 for a stack pinned at the legacy cadence and the production think interval (6).
  const from = Number.isFinite(fromTick) && fromTick < tick ? Math.max(fromTick, tick - period * 2 + 1) : tick;
  for (let t = from; t <= tick; t++) {
    if (bucket !== t % period) continue;
    if (!far || (Math.floor(t / (period * 2)) & 1) === (bucket & 1)) return true;
  }
  return false;
}

function memberRefreshDue(member, tick, activeMembers, farOrigin = null, fromTick = tick, period = DOCTRINE_REFRESH_TICKS) {
  return normalizeCombatDoctrineId(member && member.combatDoctrineId) != null
    ? doctrineRefreshDue(member, tick, farOrigin, fromTick, period)
    : activeMembers.has(member.id);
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

function normalizeOptionalPositiveInt(value) {
  if (value === undefined || value === null) return null;
  return normalizePositiveInt(value, null);
}

function normalizePositiveInt(value, fallback) {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(1, Math.floor(value));
}

function traceForLayer(trace, layer) {
  if (!trace || !trace.enabled) return null;
  if (trace.layers && !trace.layers.has(layer)) return null;
  return trace;
}
