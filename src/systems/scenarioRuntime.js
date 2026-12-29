import { formatScenarioIssue, validateScenarioDocument } from '../contracts/scenarioSchemas.js';
import { FIGURES } from '../data/narrative.js';
import { CombatDoctrineId } from '../data/aiPhaseTable.js';
import { ActivityKind, RulesOfEngagement, normalizeActivity } from '../ai/doctrine.js';
import { indexedShipLikeScan, indexedTypeScan } from '../world/livingWorldViews.js';

export const SCENARIO_RUNTIME_SCHEMA_VERSION = 1;
const SCENARIO_EVIDENCE_EVENT_CAP = 512;
const NORMALIZED_SCENARIO_STATES = new WeakSet();

export const scenarioRuntime = {
  name: 'scenarioRuntime',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers || {};
    this._contract = this.helpers.scenarioContract || null;
    this._contractPath = normalizePath(this.helpers.scenarioContractPath || '');
    this._contractHash = this.helpers.scenarioContractHash || null;
    this._lastBeatId = null;
    this._heldCues = [];
    this.helpers.applyScenarioBranch = (branchId, options = {}) => applyScenarioBranch(this, branchId, options);
    this._subscriptions = [
      this.bus.on('combat:actionStarted', (payload) => recordScenarioEvidenceEvent(this, 'combat:actionStarted', payload || {})),
      this.bus.on('tether:attached', (payload) => {
        recordScenarioEvidenceEvent(this, 'tether:attached', payload || {});
        noteSafeOpeningTether(this, payload || {});
        if (payload && payload.actorId != null && payload.actorId === this.state.playerId) speakCuedLine(this, 'first_rope');
      }),
      // Event-cued lines (fair start): Kessler speaks when the pilot does the thing the line is
      // about, never on the scenario clock, so a pilot who sits still is not talked over.
      this.bus.on('dock:undocked', () => speakCuedLine(this, 'undock')),
      this.bus.on('tether:strain', (payload) => {
        if (payload && Number(payload.ratio) > 0) speakCuedLine(this, 'first_tow');
      }),
      this.bus.on('tether:broken', (payload) => recordScenarioEvidenceEvent(this, 'tether:broken', payload || {})),
      this.bus.on('combat:damage', (payload) => noteSafeOpeningProvocation(this, payload || {})),
      this.bus.on('scenario:scavengerResponse', (payload) => noteSafeOpeningResponse(this, payload || {})),
    ];
    ensureScenarioState(this.state);

    if (this._contract) {
      const report = validateScenarioDocument(this._contract, { file: this._contractPath || this._contract.id || 'scenario' });
      if (!report.ok) {
        throw new Error('Scenario contract rejected by runtime:\n' + report.issues.map(formatScenarioIssue).join('\n'));
      }
    }
  },

  update() {
    if (!this._contract) return;
    if (this.state.mode !== 'flight' || !this.state.playerId) return;
    let scenario = ensureScenarioState(this.state);
    const active = scenario.active;
    if (!active || active.id !== this._contract.id || active.contractHash !== this._contractHash) {
      activateScenario(this, this._contract);
      scenario = this.state.scenario;
    }
    // These private phases run synchronously inside one update. Share its normalized
    // scenario record instead of cloning/normalizing the whole record at each phase.
    updateActiveBeat(this, this._contract, scenario);
    // A cue that arrived while the sim was held (the station's Launch lands while docked, before
    // the resume) speaks on the first flight tick after it.
    if (this._heldCues.length) for (const cue of this._heldCues.splice(0)) speakCuedLine(this, cue);
    syncLiveColdStartCombatants(this, scenario);
    evaluateBranchPredicates(this, this._contract, scenario);
  },

  serialize() {
    return clonePlain(ensureScenarioState(this.state));
  },

  deserialize(data) {
    this._heldCues.length = 0;
    this.state.scenario = normalizeScenarioState(data);
    rebindRestoredActors(this.state);
    this._lastBeatId = this.state.scenario.active && this.state.scenario.active.activeBeatId
      ? this.state.scenario.active.activeBeatId
      : null;
  },

  dispose() {
    while (this._subscriptions && this._subscriptions.length) {
      const unsub = this._subscriptions.pop();
      try { unsub(); } catch (_err) {}
    }
  },
};

// Restore runs after persistent entities and the combat ledger. A slot
// saved again by an older build can still name an earlier session's ID.
function rebindRestoredActors({ scenario, sessionEntityIdRemap, entities, entityList }) {
  if (!(sessionEntityIdRemap instanceof Map)) return;
  for (const [actorId, binding] of Object.entries(scenario.actorBindings)) {
    if (binding?.status !== 'bound' || binding.entityId == null) continue;
    const mapped = entities.get(sessionEntityIdRemap.get(String(binding.entityId)));
    const actor = mapped?.data?.scenarioActorId === actorId ? mapped
      : entityList.find(e => e?.data?.scenarioActorId === actorId);
    if (actor && actor.alive !== false) {
      binding.entityId = actor.id;
    } else {
      binding.entityId = null;
      binding.status = 'unresolved';
      if (!scenario.unresolvedActorIds.includes(actorId)) scenario.unresolvedActorIds.push(actorId);
    }
  }
}

function activateScenario(runtime, contract) {
  const state = runtime.state;
  runtime._heldCues.length = 0;
  const facts = {};
  for (const fact of contract.facts || []) {
    facts[fact.id] = {
      value: fact.initial == null ? null : fact.initial,
      initial: fact.initial == null ? null : fact.initial,
      owner: fact.owner || null,
    };
  }

  const actorBindings = {};
  const unresolvedActorIds = [];
  for (const actor of contract.actors || []) {
    const binding = bindActor(state, actor);
    actorBindings[actor.id] = binding;
    if (binding.status !== 'bound') unresolvedActorIds.push(actor.id);
  }

  state.scenario = {
    schemaVersion: SCENARIO_RUNTIME_SCHEMA_VERSION,
    active: {
      id: contract.id,
      name: contract.scenario,
      contractSchema: contract.schema,
      contractVersion: contract.version,
      contractHash: runtime._contractHash,
      contractPath: runtime._contractPath,
      sourceSpec: contract.sourceSpec,
      status: contract.status,
      tickRate: contract.tickRate,
      durationSeconds: contract.durationSeconds,
      beatCount: Array.isArray(contract.beats) ? contract.beats.length : 0,
      branchCount: Array.isArray(contract.branches) ? contract.branches.length : 0,
      actorCount: Array.isArray(contract.actors) ? contract.actors.length : 0,
      factCount: Array.isArray(contract.facts) ? contract.facts.length : 0,
      activeBeatId: null,
      activeBeatOrder: null,
      activeBeatWindowS: null,
    },
    facts,
    actorBindings,
    unresolvedActorIds,
    enteredBeatIds: [],
    spokenLineIds: [],
    evidence: { schemaVersion: SCENARIO_RUNTIME_SCHEMA_VERSION, events: [] },
    safeOpening: { spindleClaimed: false, demandIssuedAt: null, noFireUntilS: null, response: null, provoked: false },
  };
  state.scenario = normalizeScenarioState(state.scenario);
  runtime._lastBeatId = null;

  runtime.bus.emit('scenario:loaded', {
    scenarioId: contract.id,
    name: contract.scenario,
    contractHash: runtime._contractHash,
    beatCount: contract.beats.length,
    branchCount: contract.branches.length,
    actorCount: contract.actors.length,
    factCount: contract.facts.length,
    status: contract.status,
  });
  runtime.bus.emit('scenario:factsInitialized', {
    scenarioId: contract.id,
    factCount: contract.facts.length,
    factIds: contract.facts.map((fact) => fact.id),
  });
  runtime.bus.emit('scenario:actorBindings', {
    scenarioId: contract.id,
    boundActorIds: Object.entries(actorBindings).filter(([, binding]) => binding.status === 'bound').map(([id]) => id),
    unresolvedActorIds,
  });
}

function updateActiveBeat(runtime, contract, scenario) {
  if (!scenario.active) return;
  const beat = beatForTime(contract.beats || [], contract.status === 'skeleton' ? 0 : (runtime.state.simTime || 0));
  if (!beat || beat.id === runtime._lastBeatId) return;
  scenario.active.activeBeatId = beat.id;
  scenario.active.activeBeatOrder = beat.order;
  scenario.active.activeBeatWindowS = [beat.timeStartS, beat.timeEndS];
  if (!scenario.enteredBeatIds.includes(beat.id)) scenario.enteredBeatIds.push(beat.id);
  runtime._lastBeatId = beat.id;
  runtime.bus.emit('scenario:beatEntered', {
    scenarioId: contract.id,
    beatId: beat.id,
    order: beat.order,
    title: beat.title,
    timeStartS: beat.timeStartS,
    timeEndS: beat.timeEndS,
    proofMetricIds: (beat.proofMetricIds || []).slice(),
    presentationEventIds: (beat.presentationEventIds || []).slice(),
  });
  emitBeatDialogue(runtime, contract, beat);
}

function syncLiveColdStartCombatants(runtime, scenario) {
  const state = runtime.state;
  const activeBeatId = scenario.active && scenario.active.activeBeatId || null;
  const entered = Array.isArray(scenario.enteredBeatIds) ? scenario.enteredBeatIds : [];
  const playerId = state.playerId;
  const safe = scenario.safeOpening || (scenario.safeOpening = {});
  const now = state.simTime || 0;
  const scavengerBeat = activeBeatId === 'scavenger_arrival' || entered.includes('scavenger_arrival');
  // The first completed 47-A delivery is the player's authored combat graduation. Requiring B2
  // forced the scavenger cast to survive a sector round trip, leaving them tens of thousands of
  // world units from the player when the refusal finally armed. B1 keeps the cold open peaceful,
  // then stages the explicit demand in the same Helios frame where the actors were authored.
  const storyReady = !!(state.story && (state.story.beatIndex | 0) >= 1);
  const outsideProtection = playerOutsideHeliosProtection(state);
  if (scavengerBeat && safe.spindleClaimed && storyReady && outsideProtection && !Number.isFinite(safe.demandIssuedAt)) {
    safe.demandIssuedAt = now;
    safe.noFireUntilS = null;
    runtime.bus.emit('comms:popup', {
      id: 'scenario.47a.scavenger_demand', sender: 'SCAVENGER WING', category: 'story', ttl: 10,
      text: 'Cut the line and drift clear. Refuse, and we close in after twelve seconds.',
    });
    runtime.bus.emit('scenario:safeOpeningDemand', {
      motive: 'claim_evidence_spindle', responseRequired: true,
      formation: 'wedge', approachRange: 1900,
    });
  }
  const engagementAuthorized = !!safe.provoked
    || (scavengerBeat && safe.spindleClaimed && storyReady && outsideProtection
      && safe.response === 'refuse' && Number.isFinite(safe.noFireUntilS) && now >= safe.noFireUntilS);
  for (const entity of indexedShipLikeScan(state)) {
    if (!entity || entity.type !== 'ship' || !entity.data) continue;
    const ai = entity.data.ai;
    if (!ai || !ai.liveColdStartSafe) continue;
    const activationBeat = ai.dormantUntilBeat || null;
    const beatActive = !activationBeat || activeBeatId === activationBeat || entered.includes(activationBeat);
    const isScavenger = activationBeat === 'scavenger_arrival';
    const active = beatActive && (!isScavenger || engagementAuthorized);
    if (active) {
      if (!entity.data._liveColdStartActivated) {
        entity.team = Number.isFinite(ai.activationTeam) ? ai.activationTeam : entity.team;
        if (ai.activationFactionId) entity.factionId = ai.activationFactionId;
        authorizeLiveColdStartActor(state, entity, safe);
        entity.data._liveColdStartActivated = true;
      }
      ai.passive = false;
      if (!entity.data.combat) entity.data.combat = {};
      if (playerId && entity.data.combat.targetId == null) entity.data.combat.targetId = playerId;
    } else {
      entity.team = 0;
      entity.factionId = 'faction_free';
      ai.passive = true;
      ai.roe = RulesOfEngagement.HOLD_FIRE;
      if (entity.data.combat) {
        entity.data.combat.targetId = null;
        entity.data.combat.lockTarget = null;
        entity.data.combat.lockProgress = 0;
      }
      if (entity.data.intent) {
        entity.data.intent.fire = false;
        entity.data.intent.fireGroup = null;
      }
    }
  }
}

export function authorizeLiveColdStartActor(state, entity, safe) {
  const ai = entity.data && entity.data.ai;
  if (!ai) return;
  const isTug = ai.preferredRole === 'tug' || ai.role === '47a_thief';
  const isInterceptor = ai.preferredRole === 'interceptor' || ai.role === '47a_interceptor';
  ai.combatDoctrineId = isTug ? CombatDoctrineId.TETHER_CONTROL_RAIDER
    : isInterceptor ? CombatDoctrineId.INTERCEPTOR_FLYBY
      : CombatDoctrineId.RANGED_DISENGAGER;
  ai.motive = isTug ? 'recover_evidence_spindle'
    : isInterceptor ? 'break_claim_screen'
      : 'screen_recovery_claim';
  ai.engagementTrigger = safe && safe.provoked ? 'player_attack' : 'explicit_refusal';
  ai.zoneId = 'zone_47a_wreck_field';
  ai.approachTelegraph = isTug ? 'attach_spool' : isInterceptor ? 'engine_flare' : 'weapon_charge';
  ai.noFireResponseWindowS = 1;
  ai.activity = normalizeActivity({
    kind: ActivityKind.ATTACK_RUN,
    reason: `47a:${ai.engagementTrigger}:${isTug ? 'tug' : isInterceptor ? 'interceptor' : 'screen'}`,
    anchor: entity.pos,
    leashRadius: 2600,
    preferredRange: isTug ? 180 : isInterceptor ? 150 : 620,
    startedTick: Number.isInteger(state && state.tick) ? state.tick : Math.round((state && state.simTime || 0) * 60),
    targetId: state && state.playerId,
    encounterId: 'scenario.47a.mass-discrepancy',
  });
  ai.roe = RulesOfEngagement.WEAPONS_FREE;
}

function noteSafeOpeningTether(runtime, payload) {
  const state = runtime.state;
  if (payload.actorId !== state.playerId || payload.targetId == null) return;
  const target = state.entities && state.entities.get(payload.targetId);
  if (!target || !target.data || target.data.scenarioActorId !== 'evidence_spindle_47a') return;
  const scenario = ensureScenarioState(state);
  const safe = scenario.safeOpening || (scenario.safeOpening = {});
  safe.spindleClaimed = true;
  safe.claimedAtS = state.simTime || 0;
}

function noteSafeOpeningProvocation(runtime, payload) {
  if (payload.attackerId !== runtime.state.playerId || payload.targetId == null) return;
  const target = runtime.state.entities && runtime.state.entities.get(payload.targetId);
  const ai = target && target.data && target.data.ai;
  if (!ai || !ai.liveColdStartSafe || ai.dormantUntilBeat !== 'scavenger_arrival') return;
  const scenario = ensureScenarioState(runtime.state);
  const safe = scenario.safeOpening || (scenario.safeOpening = {});
  safe.provoked = true;
}

function noteSafeOpeningResponse(runtime, payload) {
  const choice = payload && payload.choice;
  if (choice !== 'yield' && choice !== 'refuse') return;
  const scenario = ensureScenarioState(runtime.state);
  const safe = scenario.safeOpening || (scenario.safeOpening = {});
  if (!Number.isFinite(safe.demandIssuedAt)) return;
  safe.response = choice;
  if (choice === 'refuse') safe.noFireUntilS = (runtime.state.simTime || 0) + 12;
  else safe.noFireUntilS = null;
}

function playerOutsideHeliosProtection(state) {
  if (!state || !state.world || state.world.currentSectorId !== 'sector_helios_prime') return false;
  const player = state.entities && state.entities.get(state.playerId);
  if (!player || !player.pos) return false;
  const stations = indexedTypeScan(state, 'stations');
  let station = null;
  for (const entity of stations) {
    if (entity && entity.alive !== false && entity.data && entity.data.stationId === 'station_helios') {
      station = entity;
      break;
    }
  }
  if (!station || !station.pos) return false;
  const dx = player.pos.x - station.pos.x;
  const dz = player.pos.z - station.pos.z;
  return dx * dx + dz * dz >= 1200 * 1200;
}

function recordScenarioEvidenceEvent(runtime, type, payload) {
  const scenario = ensureScenarioState(runtime.state);
  if (!scenario.active) return;
  const event = normalizeScenarioEvidenceEvent(runtime.state, type, payload);
  // A busy sector can produce hundreds of ambient dashes per minute.
  // They are not scenario actions and must not crowd out a pilot's reel.
  if (!event || (type === 'combat:actionStarted' && !involvesCast(event))) return;
  // Creation and restore normalize the ledger once. Ordinary events append in place.
  const events = scenario.evidence.events;
  events.push(event);
  if (events.length > SCENARIO_EVIDENCE_EVENT_CAP) events.splice(discardableEvent(events, runtime._contract), 1);
}

// The two v1 handoffs require an intact evidence line. Their no-break terms
// also count an NPC salvaging the Bourse wreck unless we name the spindle.
// Preserve the saved contract hash and progress when resolving those terms.
function liveCondition(predicate, term) {
  if (term.kind === 'eventCount' && term.eventType === 'tether:broken' && term.maxCount === 0
      && !term.targetActorId && !term.ownerActorId && !term.actorId
      && (predicate.id === 'predicate.47a.surrender_evidence.live_state'
        || predicate.id === 'predicate.47a.deliver_to_contact.live_state')) {
    return { ...term, targetActorId: 'evidence_spindle_47a' };
  }
  return term;
}

function discardableEvent(events, contract) {
  const ambient = events.findIndex(entry => !involvesCast(entry));
  if (ambient >= 0) return ambient;
  // The cast can fill the log with gunfire too. Keep the newest witnesses
  // for each threshold, including the extra event that proves a maximum
  // was exceeded. A later reel must never erase a cut or a broken line.
  const keep = new Set();
  for (const branch of contract?.branches || []) {
    for (const term of branch.resolutionPredicate?.all || []) {
      const condition = liveCondition(branch.resolutionPredicate, term);
      if (condition.kind !== 'actionStarted' && condition.kind !== 'eventCount') continue;
      const type = condition.kind === 'actionStarted' ? 'combat:actionStarted' : condition.eventType;
      let needed = condition.maxCount == null ? (condition.minCount ?? 1) : condition.maxCount + 1;
      for (let i = events.length - 1; i >= 0 && needed > 0; --i) {
        const event = events[i];
        if ((type && event.type !== type) || !eventMatchesCondition(event, condition)) continue;
        keep.add(event);
        needed--;
      }
    }
  }
  return Math.max(0, events.findIndex(event => !keep.has(event)));
}

// Ambient jobs also use combat actions and tethers. A freight tow expiring
// elsewhere in the sector cannot break the evidence chain or evict its reel.
function involvesCast(event) {
  return !!(event?.actorId || event?.ownerActorId || event?.targetActorId);
}

function normalizeScenarioEvidenceEvent(state, type, payload) {
  const event = {
    type,
    tick: Number.isSafeInteger(state && state.tick) ? state.tick : 0,
    simTime: Number.isFinite(state && state.simTime) ? round6(state.simTime) : 0,
  };
  if (type === 'combat:actionStarted') {
    event.actionId = stableString(payload.actionId);
    event.actorId = scenarioActorIdForEntity(state, payload.actorId);
    const target = payload.target || {};
    if (target.kind) event.targetKind = stableString(target.kind);
    if (target.kind === 'entity') {
      event.targetActorId = scenarioActorIdForEntity(state, target.entityId);
    } else if (target.kind === 'attachment') {
      const attachmentId = stableString(target.attachmentId);
      const attachment = getAttachment(state, attachmentId);
      event.attachmentId = attachmentId;
      if (attachment) {
        event.ownerActorId = scenarioActorIdForEntity(state, attachment.ownerId);
        event.targetActorId = scenarioActorIdForEntity(state, attachment.targetId);
      }
    }
    if (payload.source && typeof payload.source === 'object') {
      event.sourceKind = stableString(payload.source.kind);
      event.sourceControllerId = payload.source.controllerId == null ? null : stableString(payload.source.controllerId);
    }
  } else if (type === 'tether:attached' || type === 'tether:broken') {
    event.actorId = scenarioActorIdForEntity(state, payload.actorId);
    event.ownerActorId = payload.ownerId == null || payload.ownerId === payload.actorId
      ? event.actorId : scenarioActorIdForEntity(state, payload.ownerId);
    event.targetActorId = scenarioActorIdForEntity(state, payload.targetId);
    event.attachmentId = stableString(payload.attachmentId);
    if (payload.reason != null) event.reason = stableString(payload.reason);
  } else {
    return null;
  }
  return event;
}

function emitBeatDialogue(runtime, contract, beat) {
  const lines = Array.isArray(contract.dialogue) ? contract.dialogue : [];
  for (const line of lines) {
    // A line that speaksOn an event waits for it; only uncued lines ride the beat's clock.
    if (!line || line.beatId !== beat.id || line.speaksOn) continue;
    emitDialogueLine(runtime, contract, line);
  }
}

function emitDialogueLine(runtime, contract, line) {
  runtime.bus.emit('scenario:dialogueLine', {
    scenarioId: contract.id,
    beatId: line.beatId,
    lineId: line.id,
    speakerActorId: line.speakerActorId,
    speaker: line.speaker,
    channel: line.channel,
    text: line.text,
    presentationEventId: line.presentationEventId,
    source: 'scenario-dialogue',
  });
}

// Cued lines speak in authored order, one per event: the next unspoken cued line speaks when its
// own cue arrives, so "first rope" means the first rope after the undock line, not the tutorial's
// rock. Which lines have spoken is saved with the scenario, so a reload never repeats one.
function speakCuedLine(runtime, cue) {
  const contract = runtime._contract;
  const state = runtime.state;
  if (!contract || !state) return;
  const scenario = ensureScenarioState(state);
  if (state.mode !== 'flight' || !scenario.active || scenario.active.id !== contract.id) {
    // Docked or paused: hold the cue for the next flight tick (update drains it) instead of losing it.
    if (!runtime._heldCues.includes(cue)) runtime._heldCues.push(cue);
    return;
  }
  const spoken = scenario.spokenLineIds;
  for (const line of contract.dialogue || []) {
    if (!line || !line.speaksOn || spoken.includes(line.id)) continue;
    if (line.speaksOn !== cue) return;
    spoken.push(line.id);
    emitDialogueLine(runtime, contract, line);
    return;
  }
}

function evaluateBranchPredicates(runtime, contract, scenario) {
  if (!scenario.active || (scenario.resolution && scenario.resolution.branchId)) return;
  const matches = [];
  for (const branch of contract.branches || []) {
    if (!branch || !branch.resolutionPredicate) continue;
    if (!isBranchUnlocked(scenario, branch)) continue;
    const result = evaluatePredicate(runtime.state, scenario, branch.resolutionPredicate);
    if (result.ok) matches.push({ branch, predicate: branch.resolutionPredicate, evidence: result.evidence });
  }
  if (matches.length > 1) {
    const branchIds = matches.map((match) => match.branch.id).sort().join(', ');
    throw new Error(`Scenario branch predicate ambiguity: ${branchIds}`);
  }
  if (matches.length === 1) {
    const match = matches[0];
    applyScenarioBranch(runtime, match.branch.id, {
      source: match.predicate.source || 'live-state',
      predicateId: match.predicate.id,
      predicateEvidence: match.evidence,
    });
  }
}

function evaluatePredicate(state, scenario, predicate) {
  const evidence = [];
  for (const condition of predicate.all || []) {
    const result = evaluatePredicateCondition(state, scenario, liveCondition(predicate, condition || {}));
    if (!result.ok) return { ok: false, evidence };
    evidence.push(result.evidence);
  }
  return {
    ok: true,
    evidence: {
      predicateId: predicate.id || null,
      conditions: evidence,
    },
  };
}

// Called only by explicit diagnostics after a missed handoff. Evaluate the
// same live rules as the resolver, including witnesses outside the trace tail.
export function scenarioBranchBlockers(state, branch) {
  const scenario = state.scenario;
  if (!isBranchUnlocked(scenario, branch)) return [{ kind: 'locked', beat: branch.unlockedByBeat }];
  const failures = [];
  for (const term of branch.resolutionPredicate.all) {
    const condition = liveCondition(branch.resolutionPredicate, term);
    const { ok, evidence } = evaluatePredicateCondition(state, scenario, condition);
    if (ok) continue;
    if (condition.kind === 'eventCount' && evidence.count > 0) {
      const witness = scenarioEvidenceEvents(scenario).find(event => matchesCountedEvent(event, condition));
      evidence.witness = { ...witness };
    }
    failures.push(evidence);
  }
  return failures;
}

function matchesCountedEvent(event, condition) {
  return involvesCast(event) && (!condition.eventType || event.type === condition.eventType)
    && eventMatchesCondition(event, condition);
}

function evaluatePredicateCondition(state, scenario, condition) {
  if (condition.kind === 'beatEntered') {
    const entered = Array.isArray(scenario.enteredBeatIds) && scenario.enteredBeatIds.includes(condition.beatId);
    return {
      ok: entered,
      evidence: { kind: condition.kind, beatId: condition.beatId, entered },
    };
  }
  if (condition.kind === 'actionStarted') {
    const events = scenarioEvidenceEvents(scenario).filter((event) =>
      event.type === 'combat:actionStarted' && eventMatchesCondition(event, condition));
    return countConditionResult(events.length, condition, 1, {
      kind: condition.kind,
      actorId: condition.actorId || null,
      actionId: condition.actionId || null,
      targetActorId: condition.targetActorId || null,
      count: events.length,
      latestTick: latestTick(events),
    });
  }
  if (condition.kind === 'attachmentActive') {
    const attachments = activeAttachmentsForCondition(state, condition);
    return countConditionResult(attachments.length, condition, 1, {
      kind: condition.kind,
      ownerActorId: condition.ownerActorId || null,
      targetActorId: condition.targetActorId || null,
      count: attachments.length,
      attachmentIds: attachments.map((attachment) => attachment.id).sort(),
    });
  }
  if (condition.kind === 'actorDistance') {
    const actor = entityForScenarioActor(state, condition.actorId);
    const target = entityForScenarioActor(state, condition.targetActorId);
    const distance = actor && target && actor.alive && target.alive
      ? distance2d(actor.pos, target.pos)
      : null;
    const maxDistance = Number(condition.maxDistance);
    return {
      ok: Number.isFinite(distance) && Number.isFinite(maxDistance) && distance <= maxDistance,
      evidence: {
        kind: condition.kind,
        actorId: condition.actorId || null,
        targetActorId: condition.targetActorId || null,
        distance: Number.isFinite(distance) ? round6(distance) : null,
        maxDistance: Number.isFinite(maxDistance) ? round6(maxDistance) : null,
      },
    };
  }
  if (condition.kind === 'eventCount') {
    const events = scenarioEvidenceEvents(scenario).filter(event => matchesCountedEvent(event, condition));
    return countConditionResult(events.length, condition, condition.maxCount == null ? 1 : 0, {
      kind: condition.kind,
      eventType: condition.eventType || null,
      actorId: condition.actorId || null,
      ownerActorId: condition.ownerActorId || null,
      targetActorId: condition.targetActorId || null,
      actionId: condition.actionId || null,
      count: events.length,
      latestTick: latestTick(events),
    });
  }
  return { ok: false, evidence: { kind: condition.kind || 'unknown', reason: 'unsupported_condition' } };
}

function countConditionResult(count, condition, defaultMin, evidence) {
  const minCount = Number.isSafeInteger(condition.minCount) ? condition.minCount : defaultMin;
  const maxCount = Number.isSafeInteger(condition.maxCount) ? condition.maxCount : null;
  const ok = count >= minCount && (maxCount == null || count <= maxCount);
  return {
    ok,
    evidence: {
      ...evidence,
      minCount,
      maxCount,
    },
  };
}

function eventMatchesCondition(event, condition) {
  if (condition.actionId && event.actionId !== condition.actionId) return false;
  if (condition.actorId && event.actorId !== condition.actorId) return false;
  if (condition.ownerActorId && event.ownerActorId !== condition.ownerActorId) return false;
  if (condition.targetActorId && event.targetActorId !== condition.targetActorId) return false;
  return true;
}

function activeAttachmentsForCondition(state, condition) {
  const owner = entityForScenarioActor(state, condition.ownerActorId);
  const target = entityForScenarioActor(state, condition.targetActorId);
  if (!owner || !target) return [];
  const attachments = state.combat && state.combat.attachments && state.combat.attachments.byId || {};
  return Object.values(attachments).filter((attachment) =>
    attachment && attachment.state === 'active'
    && attachment.ownerId === owner.id
    && attachment.targetId === target.id);
}

function isBranchUnlocked(scenario, branch) {
  const active = scenario.active || {};
  return active.activeBeatId === branch.unlockedByBeat
    || (Array.isArray(scenario.enteredBeatIds) && scenario.enteredBeatIds.includes(branch.unlockedByBeat));
}

function applyScenarioBranch(runtime, branchId, options = {}) {
  const scenario = ensureScenarioState(runtime.state);
  const active = scenario.active;
  const contract = runtime._contract;
  if (!contract || !active || active.id !== contract.id) {
    return { ok: false, reason: 'scenario_not_active' };
  }
  if (scenario.resolution && scenario.resolution.branchId) {
    return { ok: false, reason: 'already_resolved', branchId: scenario.resolution.branchId };
  }

  const branch = (contract.branches || []).find((item) => item && item.id === branchId);
  if (!branch) return { ok: false, reason: 'unknown_branch', branchId };
  const unlocked = active.activeBeatId === branch.unlockedByBeat
    || (Array.isArray(scenario.enteredBeatIds) && scenario.enteredBeatIds.includes(branch.unlockedByBeat));
  if (!unlocked) {
    return {
      ok: false,
      reason: 'branch_locked',
      branchId,
      activeBeatId: active.activeBeatId || null,
      unlockedByBeat: branch.unlockedByBeat,
    };
  }

  const effects = [];
  for (const effect of branch.worldFactEffects || []) {
    const result = applyWorldFactEffect(scenario, effect);
    if (!result.ok) return { ok: false, reason: result.reason, branchId, factId: effect && effect.factId };
    effects.push(result.effect);
    runtime.bus.emit('scenario:factChanged', {
      scenarioId: contract.id,
      branchId: branch.id,
      policyId: branch.policyId,
      factId: result.effect.factId,
      op: result.effect.op,
      before: clonePlain(result.effect.before),
      after: clonePlain(result.effect.after),
      source: options.source || branch.policyId || 'policy',
    });
  }

  const resolution = {
    branchId: branch.id,
    policyId: branch.policyId,
    source: options.source || branch.policyId || 'policy',
    tick: Number.isSafeInteger(runtime.state.tick) ? runtime.state.tick : 0,
    simTime: Number.isFinite(runtime.state.simTime) ? runtime.state.simTime : 0,
    outcomeTags: Array.isArray(branch.outcomeTags) ? branch.outcomeTags.slice() : [],
    lifecycle: clonePlain(branch.lifecycle || {}),
    effects,
  };
  if (options.predicateId) resolution.predicateId = options.predicateId;
  if (options.predicateEvidence) resolution.predicateEvidence = clonePlain(options.predicateEvidence);
  scenario.resolution = clonePlain(resolution);
  runtime.bus.emit('scenario:branchResolved', {
    scenarioId: contract.id,
    branchId: branch.id,
    policyId: branch.policyId,
    summary: branch.summary,
    outcomeTags: resolution.outcomeTags.slice(),
    lifecycle: clonePlain(resolution.lifecycle),
    effects: clonePlain(effects),
    source: resolution.source,
    predicateId: options.predicateId || null,
    predicateEvidence: options.predicateEvidence ? clonePlain(options.predicateEvidence) : null,
  });
  return { ok: true, ...clonePlain(resolution) };
}

function applyWorldFactEffect(scenario, effect) {
  if (!effect || !effect.factId || !scenario.facts || !scenario.facts[effect.factId]) {
    return { ok: false, reason: 'unknown_fact' };
  }
  const fact = scenario.facts[effect.factId];
  const before = clonePlain(fact.value);
  let after;
  if (effect.op === 'set') {
    after = clonePlain(effect.value);
  } else if (effect.op === 'increment') {
    const a = Number(fact.value || 0);
    const b = Number(effect.value);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return { ok: false, reason: 'invalid_increment' };
    after = a + b;
  } else if (effect.op === 'append') {
    const list = Array.isArray(fact.value) ? fact.value.slice() : [];
    list.push(clonePlain(effect.value));
    after = list;
  } else {
    return { ok: false, reason: 'unsupported_fact_op' };
  }
  fact.value = after;
  return {
    ok: true,
    effect: {
      factId: effect.factId,
      op: effect.op,
      before,
      after: clonePlain(after),
    },
  };
}

function beatForTime(beats, simTime) {
  if (!Array.isArray(beats) || beats.length === 0) return null;
  const t = Math.max(0, Number(simTime) || 0);
  for (const beat of beats) {
    if (t >= beat.timeStartS && t < beat.timeEndS) return beat;
  }
  return t >= beats[beats.length - 1].timeEndS ? beats[beats.length - 1] : beats[0];
}

function bindActor(state, actor) {
  const narrativeBinding = bindNarrativeActor(actor);
  if (narrativeBinding) return narrativeBinding;
  const entity = findActorEntity(state, actor);
  if (entity) {
    return {
      status: 'bound',
      entityId: entity.id,
      role: actor.role,
      assetRef: actor.assetRef || null,
    };
  }
  return {
    status: 'unresolved',
    entityId: null,
    role: actor.role,
    assetRef: actor.assetRef || null,
  };
}

function bindNarrativeActor(actor) {
  if (!actor || actor.role !== 'remote_contact') return null;
  const assetRef = typeof actor.assetRef === 'string' ? actor.assetRef : '';
  const prefix = 'lore.contact.';
  if (!assetRef.startsWith(prefix)) return null;
  const figureId = assetRef.slice(prefix.length);
  const figure = FIGURES && FIGURES[figureId];
  if (!figure) return null;
  return {
    status: 'bound',
    entityId: null,
    role: actor.role,
    assetRef: actor.assetRef || null,
    source: {
      kind: 'narrativeFigure',
      figureId,
      name: figure.name || figureId,
    },
  };
}

export function findActorEntity(state, actor) {
  if (!state || !actor) return null;
  if (actor.id === 'player_kestrel' && state.playerId != null && state.entities) {
    const player = state.entities.get(state.playerId);
    if (player) return player;
  }
  const list = Array.isArray(state.entityList) ? state.entityList : [];
  for (const entity of list) {
    const data = entity && entity.data || {};
    if (data.scenarioActorId === actor.id) return entity;
    if (data.scenarioRole === actor.role) return entity;
    if (actor.assetRef && (data.assetRef === actor.assetRef || data.defId === actor.assetRef)) return entity;
  }
  return null;
}

function scenarioActorIdForEntity(state, entityId) {
  if (entityId == null || !state) return null;
  const id = Number(entityId);
  if (!Number.isSafeInteger(id)) return null;
  const entity = state.entities && state.entities.get(id);
  const direct = entity && entity.data && entity.data.scenarioActorId;
  if (typeof direct === 'string' && direct) return direct;
  const bindings = state.scenario && state.scenario.actorBindings || {};
  for (const [actorId, binding] of Object.entries(bindings)) {
    if (binding && binding.entityId === id) return actorId;
  }
  return null;
}

function entityForScenarioActor(state, actorId) {
  if (!state || !actorId) return null;
  const binding = state.scenario && state.scenario.actorBindings && state.scenario.actorBindings[actorId];
  if (binding && binding.status === 'bound' && binding.entityId != null && state.entities) {
    const entity = state.entities.get(binding.entityId);
    if (entity) return entity;
  }
  const list = Array.isArray(state.entityList) ? state.entityList : [];
  for (const entity of list) {
    if (entity && entity.data && entity.data.scenarioActorId === actorId) return entity;
  }
  return null;
}

function getAttachment(state, attachmentId) {
  const attachments = state && state.combat && state.combat.attachments && state.combat.attachments.byId || {};
  return attachmentId == null ? null : attachments[String(attachmentId)] || null;
}

function ensureScenarioState(state) {
  const current = state.scenario;
  if (current && typeof current === 'object' && !Array.isArray(current)
    && NORMALIZED_SCENARIO_STATES.has(current)) return current;
  state.scenario = normalizeScenarioState(current);
  return state.scenario;
}

function normalizeScenarioState(data) {
  const src = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  const out = {
    schemaVersion: SCENARIO_RUNTIME_SCHEMA_VERSION,
    active: src.active && typeof src.active === 'object' ? clonePlain(src.active) : null,
    facts: src.facts && typeof src.facts === 'object' && !Array.isArray(src.facts) ? clonePlain(src.facts) : {},
    actorBindings: src.actorBindings && typeof src.actorBindings === 'object' && !Array.isArray(src.actorBindings)
      ? clonePlain(src.actorBindings)
      : {},
    unresolvedActorIds: Array.isArray(src.unresolvedActorIds) ? src.unresolvedActorIds.filter((id) => typeof id === 'string') : [],
    enteredBeatIds: Array.isArray(src.enteredBeatIds) ? src.enteredBeatIds.filter((id) => typeof id === 'string') : [],
    // Saves from before event-cued dialogue have none: a save always carries its contract hash,
    // and a changed contract re-activates the scenario from scratch, so empty is the honest start.
    spokenLineIds: Array.isArray(src.spokenLineIds) ? src.spokenLineIds.filter((id) => typeof id === 'string') : [],
    evidence: normalizeScenarioEvidence(src.evidence),
    safeOpening: src.safeOpening && typeof src.safeOpening === 'object' && !Array.isArray(src.safeOpening)
      ? clonePlain(src.safeOpening)
      : { spindleClaimed: false, demandIssuedAt: null, noFireUntilS: null, response: null, provoked: false },
  };
  if (src.resolution && typeof src.resolution === 'object' && !Array.isArray(src.resolution)) {
    out.resolution = clonePlain(src.resolution);
  }
  NORMALIZED_SCENARIO_STATES.add(out);
  return out;
}

function normalizeScenarioEvidence(data) {
  const src = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  const events = Array.isArray(src.events)
    ? src.events.map(normalizeStoredEvidenceEvent).filter(Boolean).slice(-SCENARIO_EVIDENCE_EVENT_CAP)
    : [];
  return {
    schemaVersion: SCENARIO_RUNTIME_SCHEMA_VERSION,
    events,
  };
}

function normalizeStoredEvidenceEvent(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out = {
    type: stableString(value.type),
    tick: Number.isSafeInteger(value.tick) ? value.tick : 0,
    simTime: Number.isFinite(value.simTime) ? round6(value.simTime) : 0,
  };
  for (const key of [
    'actionId',
    'actorId',
    'targetKind',
    'targetActorId',
    'ownerActorId',
    'attachmentId',
    'sourceKind',
    'sourceControllerId',
    'reason',
  ]) {
    // Present-but-null stays present: the live producer stamps those keys null, and
    // straight play carries them — dropping them here would diverge every restore.
    if (key in value) out[key] = value[key] == null ? null : stableString(value[key]);
  }
  return out.type ? out : null;
}

function scenarioEvidenceEvents(scenario) {
  return scenario && scenario.evidence && Array.isArray(scenario.evidence.events)
    ? scenario.evidence.events
    : [];
}

function latestTick(events) {
  let tick = null;
  for (const event of events) {
    if (Number.isSafeInteger(event.tick) && (tick == null || event.tick > tick)) tick = event.tick;
  }
  return tick;
}

function distance2d(a, b) {
  if (!a || !b) return null;
  const ax = Number(a.x), az = Number(a.z), bx = Number(b.x), bz = Number(b.z);
  if (![ax, az, bx, bz].every(Number.isFinite)) return null;
  return Math.hypot(ax - bx, az - bz);
}

function stableString(value) {
  if (value == null) return null;
  const text = String(value);
  return text ? text : null;
}

function round6(value) {
  return Number.isFinite(value) ? Math.round(value * 1e6) / 1e6 : 0;
}

function clonePlain(value) {
  if (value == null) return value;
  const t = typeof value;
  if (t === 'number') return Number.isFinite(value) ? value : 0;
  if (t === 'string' || t === 'boolean') return value;
  if (Array.isArray(value)) return value.map(clonePlain);
  if (t === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      const cloned = clonePlain(value[key]);
      if (cloned !== undefined) out[key] = cloned;
    }
    return out;
  }
  return undefined;
}

function normalizePath(path) {
  return String(path || '').replace(/\\/g, '/').replace(/^\.\//, '');
}
