import { doctrineDangerTellEnds, doctrineTellPresentationTick, isDoctrineDangerTellEnd, isRequiredDoctrineDangerTell, resolveDoctrineDangerTellSource } from '../runtime/requiredCombatOutcomes.js';
import { HELIOS_CLAIM_OPENING, heliosClaimVisualEpoch } from './heliosClaimOpening.js';
import { richSeamOpportunityReadout } from './fieldDepletion.js';
import { getPresentationRecipe } from '../presentation/cueRecipes.js';
import { successfulPickupAmount } from '../core/pickupAcceptance.js';
import { normalizePresentationEvent } from '../presentation/cueSchema.js';
import { chargeCueLanes, isCriticalCue, laneBudgetReason } from '../presentation/cueArbitration.js';
import { worldSiteConditionText } from '../presentation/worldSiteDamageStates.js';
import { worldSiteManifestById } from '../data/worldSiteManifests.js';
import { damageLayerHierarchy, doctrinePhaseStage, grammarForDoctrine, isLiveDoctrineId } from '../presentation/combatChoreography.js';
import { enemyMindTell } from '../presentation/enemyMindTells.js';
import { enemyTellJobFor, ENEMY_JOB_WORDS, ENEMY_HULL_TELL } from '../data/enemyJobs.js';
import { classifyDrillWarning, drillHardnessBand, fieldDepletionBand, seamQualityTag } from '../presentation/miningChoreography.js';
import {
  arrivalHeading,
  cruiseDropCueId,
  jumpFailureTag,
  sectorPaletteTag,
  travelSequence,
} from '../presentation/travelChoreography.js';
import {
  COMBAT_ACTION_LIFECYCLE_EVENTS,
  requestCombatActionAudio,
} from '../presentation/combatActionCues.js';
import { bindAttackCausalBus } from '../combat/attackHit.js';
import { endRichSeamGlint } from '../presentation/richSeamGlint.js';
import { telegraphAdmissionPriority } from '../presentation/telegraphPriority.js';
import { isSwarmGlass } from '../ui/swarmGlass.js';

export const PRESENTATION_ORCHESTRATOR_SCHEMA_VERSION = 1;

const SCENARIO_CUE_TARGET_ACTORS = Object.freeze({
  'scenario.signal.pulse': 'evidence_spindle_47a',
  'scenario.comms.kessler': 'contact_kessler',
  'scenario.comms.denial': 'official_recovery_tug',
  'scenario.objective.priority_split': 'civilian_pod',
  'scenario.branch.resolved': 'evidence_spindle_47a',
});

// Per-tick lane budgets and the critical reserve inside them now live in
// src/presentation/cueArbitration.js (CUE_LANE_BUDGETS / CUE_LANE_CRITICAL_RESERVE) so the budget
// table is declared data that tests can assert. Totals are unchanged from the table that used to
// live here.

// Dedupe identity includes source/target/sequence ids, so a long campaign can
// produce an effectively unbounded key stream.  Keep only records that can
// still suppress a cue.  Sweeping once per simulated second makes retention
// bounded by the active dedupe windows without adding per-frame work.
const DEDUPE_SWEEP_INTERVAL_TICKS = 60;

// Massline cues whose OBSERVER, by construction, only ever describes the player's own line.
// masslineThreats and masslineImpacts both read nothing but `state.player.tether`, so every record
// they produce is a statement about the player's own swing. But cueSchema.inferRelevance can only
// key on entity identity, and for these two the identities are the THREATENING body and the STRUCK
// body — neither is the player. Relevance therefore fell through to the distance table (measured:
// 0.52 at 100wu, 0.28 past 250wu), landing below presentationAdapters' PLAYER_LANE_RELEVANCE_FLOOR
// of 0.8, and the HUD alert, the accessibility caption and the camera kick were all dropped — the
// signature verb got quieter the further out the player worked.
//
// This is a FLOOR, not an override, and the distinction is load-bearing. 0.88 is inferRelevance's
// "the player is the source" tier; 1.0 is its "addressed TO the player" tier, and
// presentationAdapters._applyAccessibility turns >= 0.9 into an ASSERTIVE screen-reader interrupt.
// Declaring a flat 1 here would clobber masslineImpacts' deliberately-chosen 0.88 and promote a
// payoff cue over real warnings (see masslineImpacts.js:178-180); declaring a flat 0.88 would
// demote the genuine "the slung mass hit ME" case, which inference correctly rates 1. Raising only
// what falls below keeps both ends honest — and means the next cue added to these two observers is
// player-visible by default, without its author having to remember why.
const MASSLINE_OBSERVER_PLAYER_RELEVANCE_FLOOR = 0.88;

export const presentationOrchestrator = {
  name: 'presentationOrchestrator',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus;
    // PQ-133.04 R4: mount the causal tap the compiled-continuation receipt publishes through.
    // attackHit.js is pure machinery and reaches no bus of its own; the arbiter — the event's
    // only consumer — binds its own bus as the publish target and unbinds on dispose.
    bindAttackCausalBus(this.bus);
    this._lastByDedupeKey = new Map();
    this._nextDedupeSweepTick = 0;
    this._lastDedupeTick = -Infinity;
    this._dedupeKeysPruned = 0;
    this._dedupeSweepCount = 0;
    this._dedupeSweepScanned = 0;
    this._dedupeSweepMaxEntries = 0;
    this._dedupePeakKeys = 0;
    this._laneCounts = {};
    this._laneTick = -1;
    this._emitted = 0;
    this._suppressed = 0;
    this._lastCue = null;
    this._doctrineCycles = new Map();
    this._miningCycle = null;
    this._lastMiningCargoTick = -Infinity;
    this._drillContactBand = null;
    this._travelCycle = null;
    this._travelRecoveryPending = null;
    this._lastCorridorSequence = null;
    this._lastTravelSectorId = null;
    this._subscriptions = [
      this.bus.on('scenario:beatEntered', (payload) => this._onScenarioBeat(payload || {})),
      this.bus.on('tether:attached', (payload) => this._onTetherAttached(payload || {})),
      this.bus.on('tether:nearBreak', (payload) => this._emitCue('tether.near_break', payload || {}, {
        sourceEvent: 'tether:nearBreak',
        sourceId: payload && payload.actorId,
        targetId: payload && payload.targetId,
        material: 'massline',
        magnitude: Math.max(1, Number(payload && payload.tension) || 0, Number(payload && payload.impulse) || 0),
      })),
      this.bus.on('tether:broken', (payload) => {
        // The attachment authority publishes this low-level receipt synchronously before
        // tetherGameplay publishes the semantic ordinary-release pair. Treating `tether_cut` as a
        // failure here made a normal pilot release fire the full break camera/audio/UI/VFX recipe
        // before the release recoil. Other reasons remain genuine line failures or authored cuts.
        // Voluntary cuts and boundary drops are not snaps. tether_cut is the pilot's
        // release; accepted is a receiver taking the load; the rest is leaving the
        // line behind (dock, flight exit, sector). They must not banner MASSLINE BROKEN.
        const cueId = tetherBreakCueForReason(payload && payload.reason);
        if (!cueId) return false;
        return this._emitCue(cueId, payload || {}, {
          sourceEvent: 'tether:broken',
          sourceId: tetherBreakCueSourceId(this.state, payload),
          targetId: payload && payload.targetId,
          material: 'massline',
          magnitude: Math.max(1, Number(payload && payload.tension) || 0, Number(payload && payload.impulse) || 0),
        });
      }),
      // Rung 10 — massline threat feedback, the consume half of masslineThreats' rung-09 emit.
      // Severity (0..1) drives magnitude so adapters scale sting/warn intensity, and the threat
      // kind rides the tags for downstream flavor. Sibling of tether.near_break above. SF-023:
      // the sweep-commit kind gets its own cue variant — "a hostile blade is ABOUT to cut the
      // line at this point" must not read as the generic swing alarm.
      this.bus.on('massline:threat', (payload) => this._emitCue(masslineThreatCueId(payload && payload.kind), payload || {}, {
        sourceEvent: 'massline:threat',
        targetId: payload && payload.targetId,
        material: 'massline',
        magnitude: Math.max(1, finiteScore(payload && payload.severity) * 100),
        tags: ['threat', payload && payload.kind].filter(Boolean),
        playerRelevanceFloor: MASSLINE_OBSERVER_PLAYER_RELEVANCE_FLOOR,
      })),
      // Rung 14 — whip-impact feedback, the consume half of masslineImpacts' rung-13 emit. The
      // struck body is the cue target (that's where the crack lands); the whipped mass rides as
      // sourceId. Severity (0..1) drives magnitude so adapters scale the sting, and the rating +
      // latched/slung ride the tags for downstream flavor. Sibling of massline.threat above.
      this.bus.on('tether:whipImpact', (payload) => this._emitCue('tether.whip_impact', payload || {}, {
        sourceEvent: 'tether:whipImpact',
        sourceId: payload && payload.targetId,
        targetId: payload && payload.victimId,
        material: 'massline',
        magnitude: Math.max(1, finiteScore(payload && payload.severity) * 100),
        tags: ['whip', payload && payload.rating, payload && payload.slung ? 'slung' : 'latched'].filter(Boolean),
        playerRelevanceFloor: MASSLINE_OBSERVER_PLAYER_RELEVANCE_FLOOR,
      })),
      // PQ-030 reuses the accepted Massline-impact feedback budget for the distinct physical event:
      // a taut Monofilament Sweep line crossing a hostile. The fitted head and sweep tags preserve
      // semantic identity without adding another concurrent audio/VFX/UI budget family.
      this.bus.on('massline:sweepImpact', (payload) => this._emitCue('tether.whip_impact', payload || {}, {
        sourceEvent: 'massline:sweepImpact',
        sourceId: payload && payload.targetId,
        targetId: payload && payload.victimId,
        material: 'massline',
        magnitude: Math.max(1, finiteScore(payload && payload.severity) * 100),
        tags: ['monofilament', 'sweep', payload && payload.rating].filter(Boolean),
        playerRelevanceFloor: MASSLINE_OBSERVER_PLAYER_RELEVANCE_FLOOR,
      })),
      // Prompt 03 — release-rated feedback. Classification tiers map to escalating cues; "messy"
      // intentionally has no recipe, so _emitCue suppresses it (missing_recipe) and no
      // presentation:cue is emitted. The releaseScore drives magnitude so adapters can scale.
      this.bus.on('tether:releaseRated', (payload) => this._onReleaseRated(payload || {})),
      this.bus.on('massline:releaseValidated', (payload) => this._onMasslineReleaseValidated(payload || {})),
      this.bus.on('combat:damage', (payload) => this._onCombatDamage(payload || {}), { presentation: true }),
      this.bus.on('ai:telegraph', (payload) => this._onDoctrineTelegraph(payload || {}), { committedPresentation: true }),
      this.bus.on('ai:counterTether', (payload) => this._onCounterTether(payload || {})),
      this.bus.on('ai:doctrinePhase', (payload) => this._onDoctrinePhase(payload || {}), { committedPresentation: true }),
      this.bus.on('ai:flee', (payload) => this._onDoctrineWithdraw(payload || {})),
      // CW-TELLS (INV-21 item 5): the Enemy Mind's decisions speak through the same cue
      // family as doctrine telegraphs — the mind becomes legible instead of debug-only.
      this.bus.on('ai:mind:decision', (payload) => this._onEnemyMindTell('decision', payload || {})),
      this.bus.on('ai:mind:mistake', (payload) => this._onEnemyMindTell('mistake', payload || {})),
      this.bus.on('combat:fire', (payload) => this._onCombatFire(payload || {})),
      this.bus.on('combat:actionStarted', (payload) => this._onCombatActionStarted(payload || {})),
      ...COMBAT_ACTION_LIFECYCLE_EVENTS.map((sourceEvent) => (
        this.bus.on(sourceEvent, (payload) => this._onCombatActionLifecycle(sourceEvent, payload || {}))
      )),
      this.bus.on('projectile:nearMiss', (payload) => this._onProjectileNearMiss(payload || {})),
      this.bus.on('entity:killed', (payload) => this._onEntityKilled(payload || {}), { presentation: true }),
      this.bus.on('entity:destroyed', (payload) => this._clearDoctrineCyclesFor(payload && payload.id), { presentation: true }),
      this.bus.on('cruise:charging', (payload) => this._onTravelCruiseCharging(payload || {})),
      this.bus.on('cruise:engaged', (payload) => this._onTravelCruiseEngaged(payload || {})),
      this.bus.on('cruise:dropped', (payload) => this._onTravelCruiseDropped(payload || {})),
      this.bus.on('gate:range', (payload) => this._onTravelGateRange(payload || {})),
      this.bus.on('world:membership', (payload) => this._onTravelMembership(payload || {})),
      this.bus.on('jump:chargeStart', (payload) => this._onTravelJumpChargeStart(payload || {})),
      this.bus.on('jump:chargeTick', (payload) => this._onTravelJumpChargeTick(payload || {})),
      this.bus.on('jump:start', (payload) => this._onTravelJumpCommitted(payload || {})),
      this.bus.on('jump:chargeAbort', (payload) => this._onTravelJumpFailed(payload || {})),
      this.bus.on('jump:arrive', (payload) => this._onTravelJumpArrive(payload || {})),
      this.bus.on('sector:discovered', (payload) => this._onTravelSectorDiscovered(payload || {})),
      this.bus.on('interdiction:triggered', (payload) => this._onTravelInterdiction(payload || {})),
      this.bus.on('field:richSeamVisible', (payload) => this._onHeliosClaimVisible(payload || {})),
      this.bus.on('scan:pulse', (payload) => this._onMiningSurveyPulse(payload || {})),
      this.bus.on('scan:completed', (payload) => this._onMiningSurveyResolved(payload || {})),
      this.bus.on('signal:scanResults', (payload) => this._onMiningSignalResults(payload || {})),
      this.bus.on('signal:tracked', (payload) => this._onMiningSignalTracked(payload || {})),
      this.bus.on('signal:investigated', (payload) => this._onMiningSignalInvestigated(payload || {})),
      // FB-131 — the scanner speaks: escape, each counted bearing (anomaly triangulation and
      // the band's canonical receipt share the bearing voice), wreck reveal, debris cache.
      this.bus.on('scanner:ghostEscaped', (payload) => this._onSurveyGhostEscaped(payload || {})),
      this.bus.on('anomaly:bearing', (payload) => this._onSurveyBearing('anomaly:bearing', payload || {})),
      this.bus.on('band:bearingReceipt', (payload) => this._onSurveyBearing('band:bearingReceipt', payload || {})),
      this.bus.on('scan:wreckRevealed', (payload) => this._onSurveyRevealed('scan:wreckRevealed', payload || {})),
      this.bus.on('scan:debrisCache', (payload) => this._onSurveyRevealed('scan:debrisCache', payload || {})),
      this.bus.on('mining:start', (payload) => this._onMiningStart(payload || {})),
      this.bus.on('mining:stop', (payload) => this._onMiningStop(payload || {})),
      this.bus.on('mining:tick', (payload) => this._onMiningTick(payload || {})),
      this.bus.on('mining:seamHit', (payload) => this._onMiningSeamReward(payload || {})),
      // The heat/vent rhythm's presentation half. cueRecipes has declared mining.vent.ready and
      // audioSystem has shipped sfx_vent_chime. mining:overheated is retired by design — the
      // gauge pegs without locking the beam, so no overheat edge exists to present.
      this.bus.on('mining:ventReady', (payload) => this._onMiningHeatEdge('mining.vent.ready', 'mining:ventReady', payload || {})),
      this.bus.on('mining:yield', (payload) => this._onMiningYield(payload || {})),
      this.bus.on('asteroid:chunked', (payload) => this._onMiningFracture(payload || {})),
      this.bus.on('mining:richCoreExposed', (payload) => this._onMiningRichCore('mining.rich_core.exposed', 'mining:richCoreExposed', payload || {})),
      this.bus.on('mining:richCoreChargeStart', (payload) => this._onMiningRichCore('mining.rich_core.charge', 'mining:richCoreChargeStart', payload || {})),
      this.bus.on('mining:richCoreCompleted', (payload) => this._onMiningRichCore('mining.rich_core.completed', 'mining:richCoreCompleted', payload || {})),
      this.bus.on('mining:richCoreFizzle', (payload) => this._onMiningRichCore('mining.rich_core.fizzle', 'mining:richCoreFizzle', payload || {})),
      this.bus.on('mining:bulkRequiresTether', (payload) => this._onMiningBulkRequiresTether(payload || {})),
      this.bus.on('pickup:collected', (payload) => this._onMiningPickupCollected(payload || {})),
      this.bus.on('cargo:massSettled', (payload) => this._onMiningCargoMass(payload || {})),
      this.bus.on('cargo:full', (payload) => this._onMiningCargoFull(payload || {})),
      this.bus.on('fieldDepletion:changed', (payload) => this._onMiningFieldAftermath(payload || {})),
      this.bus.on('field:regrown', (payload) => this._onMiningFieldRegrown(payload || {})),
      this.bus.on('field:richSeamMissed', (payload) => this._onRichSeamMissed(payload || {})),
      this.bus.on('drill:warn', (payload) => this._onMiningDrillWarning(payload || {})),
      this.bus.on('drill:start', () => { this._drillContactBand = null; }),
      this.bus.on('drill:scanPulse', (payload) => this._onMiningDrillScan(payload || {})),
      this.bus.on('drill:spark', (payload) => this._onMiningDrillContact(payload || {})),
      this.bus.on('drill:break', (payload) => this._onMiningDrillBreak(payload || {})),
      this.bus.on('drill:yield', (payload) => this._onMiningDrillYield(payload || {})),
      this.bus.on('drill:gasHit', (payload) => this._onMiningDrillGas(payload || {})),
      // PQ-130.08 / law §5 "Hopper full". drill.js raises its own `drill:cargoFull` receipt, but
      // nothing consumed it: the only path to `mining.cargo.full` was `cargo:full` (surface mining)
      // plus a text classifier keyed on 'Cargo holds are full!', a string that appears nowhere in
      // src/. The refusal was therefore expressionless AND silent in the mine.
      this.bus.on('drill:cargoFull', (payload) => this._onDrillCargoFull(payload || {})),
      this.bus.on('drill:end', (payload) => this._onMiningDrillEnd(payload || {})),
      this.bus.on('drill:retry', (payload) => this._onMiningDrillRetry(payload || {})),
      this.bus.on('sector:enter', (payload) => {
        this._resetMiningRuntime();
        this._onTravelSectorEnter(payload || {});
      }),
      this.bus.on('combat:subsystemDisabled', (payload) => this._emitCue('subsystem.disabled', payload || {}, {
        sourceEvent: 'combat:subsystemDisabled',
        targetId: payload && payload.targetId,
        subsystemId: payload && payload.subsystemId,
        material: 'subsystem',
      })),
      // The enable edge existed (subsystems.js emits it with cueId 'combat.subsystem.restored') but
      // nothing translated it: a rebooted drive/sensor/weapon returned silently. Lighter sibling of
      // the disable cue — confirmation, not alarm.
      this.bus.on('combat:subsystemEnabled', (payload) => this._emitCue('subsystem.restored', payload || {}, {
        sourceEvent: 'combat:subsystemEnabled',
        targetId: payload && payload.targetId,
        subsystemId: payload && payload.subsystemId,
        material: 'subsystem',
      })),
      // PQ-133.04 R4 — the compiled continuation (attackHit's bounce seam) reaches the arbiter as
      // a semantic receipt. The receipt identity (projectile + tick + contact point) rides
      // `sequence`, so the existing dedupe machinery merges any re-publish of the SAME
      // continuation within the window while distinct banks in the same tick stay distinct cues.
      // The stricken surface is the cue's target; the shooter is its source, so a player-aimed
      // bank infers participant relevance without a special floor.
      this.bus.on('combat:bounceContinued', (payload) => {
        const p = payload || {};
        return this._emitCue('combat.bounce', p, {
          sourceEvent: 'combat:bounceContinued',
          sourceId: p.ownerId != null ? p.ownerId : null,
          targetId: p.targetId != null ? p.targetId : null,
          material: 'projectile',
          sequence: bounceContinuationSequence(p),
          tags: ['bounce', p.material].filter(Boolean),
        });
      }),
      // Vector-mine lifetime expiry carried position and owner but reached no presentation lane —
      // an armed mine popped out of the world. Small puff; ownerId is the source so a player's own
      // mine expiring still infers participant relevance.
      this.bus.on('weapons:mineExpired', (payload) => this._emitCue('ordnance.expired', payload || {}, {
        sourceEvent: 'weapons:mineExpired',
        sourceId: payload && payload.ownerId,
        material: 'ordnance',
      })),
      // A rated cluster moment (well + primed light, >=3 secondaries) was published into a void —
      // banner + caption + camera + audio + VFX ride the same lane machinery as whip impacts.
      this.bus.on('fields:clusterDetonate', (payload) => this._onClusterDetonate(payload || {})),
      this.bus.on('scenario:branchResolved', (payload) => this._onScenarioBranchResolved(payload || {})),
      this.bus.on('game:new', () => this._resetRuntime()),
      this.bus.on('game:started', () => this._resetRuntime()),
      this.bus.on('save:loaded', () => this._resetRuntime()),
      // PQ-023 family (c): World Site damage / recovery. These two receipts already existed and
      // carried the authoritative transition; nothing was listening on the presentation side.
      this.bus.on('worldSite:failureReceipt', (payload) => this._onWorldSiteFailure(payload || {})),
      this.bus.on('worldSite:operationReceipt', (payload) => this._onWorldSiteOperation(payload || {})),
      // Lane2's witnessed incident: freight:cargoSpilled already carries the real pods, custody,
      // cause and causer — traffic dispatches salvors, economy levies restitution, bark speaks the
      // owner identity — but nothing presented it. The beacon ring + jettison voice answer where
      // the pods are; the receipt/caption surface only when the cue is player-addressed.
      this.bus.on('freight:cargoSpilled', (payload) => this._onFreightCargoSpilled(payload || {})),
    ];
  },

  dispose() {
    while (this._subscriptions && this._subscriptions.length) {
      const unsub = this._subscriptions.pop();
      try { unsub(); } catch (_err) {}
    }
    // Release the causal tap with the arbiter that bound it: an unmounted orchestrator must
    // not leave combat publishing into a bus nobody consumes.
    bindAttackCausalBus(null);
  },

  inspect() {
    return {
      schema: 'spaceface.presentationOrchestratorInspect.v1',
      schemaVersion: PRESENTATION_ORCHESTRATOR_SCHEMA_VERSION,
      emitted: this._emitted || 0,
      suppressed: this._suppressed || 0,
      lastCue: this._lastCue,
      combatActionLifecycle: this._combatActionLog ? this._combatActionLog.slice() : [],
      activeDedupeKeys: this._lastByDedupeKey ? this._lastByDedupeKey.size : 0,
      dedupeKeysPruned: this._dedupeKeysPruned || 0,
      dedupeSweepCount: this._dedupeSweepCount || 0,
      dedupeSweepScanned: this._dedupeSweepScanned || 0,
      dedupeSweepMaxEntries: this._dedupeSweepMaxEntries || 0,
      dedupePeakKeys: this._dedupePeakKeys || 0,
    };
  },

  _resetRuntime() {
    if (this._lastByDedupeKey) this._lastByDedupeKey.clear();
    this._nextDedupeSweepTick = 0;
    this._lastDedupeTick = -Infinity;
    if (this._doctrineCycles) this._doctrineCycles.clear();
    this._resetMiningRuntime();
    this._resetTravelRuntime();
    this._laneCounts = {};
    this._laneTick = -1;
    this._lastCue = null;
    this._combatActionLog = [];
    this._combatActionLastTick = Object.create(null);
    if (this._combatActionAudioHost) {
      this._combatActionAudioHost._combatActionLog = this._combatActionLog;
      this._combatActionAudioHost._combatActionLastTick = this._combatActionLastTick;
    }
  },

  _onScenarioBeat(payload) {
    // FIX-05: a scenario beat is Adventure narrative — its comms hails (OFFICIAL DENIAL)
    // and objective cards must never present inside a live Swarm round.
    if (isSwarmGlass(this.state)) return;
    for (const cueId of payload.presentationEventIds || []) {
      if (!cueId.startsWith('scenario.')) continue;
      const actorId = SCENARIO_CUE_TARGET_ACTORS[cueId] || null;
      const targetId = actorId ? resolveActorEntityId(this.state, actorId) : null;
      this._emitCue(cueId, payload, {
        sourceEvent: 'scenario:beatEntered',
        sourceId: payload.scenarioId || null,
        targetId,
        material: cueId.includes('.comms.') ? 'comms' : 'scenario',
        sequence: payload.beatId || null,
        tags: ['beat', payload.beatId].filter(Boolean),
        // A story beat is addressed TO THE PLAYER by definition — a comms hail or an objective split
        // is not a thing that happens at a location. These cues do carry a targetId (the actor the
        // beat is about), so leaving relevance to be inferred would run the distance falloff in
        // cueSchema.js:118-121 and silently drop the narrative off the HUD whenever the actor
        // happened to be far away. State it instead of inferring it.
        playerRelevance: 1,
      });
    }
  },

  _onCombatDamage(payload) {
    const layers = damageLayerHierarchy(payload);
    const hasLayerReceipt = Number.isFinite(payload.shieldDamage) || Number.isFinite(payload.armorDamage) || Number.isFinite(payload.hullDamage);
    if (hasLayerReceipt) {
      this._emitCue('combat.damage.applied', payload, {
        sourceEvent: 'combat:damage',
        sourceId: payload.attackerId,
        targetId: payload.targetId,
        material: payload.dominantLayer || layers[layers.length - 1] || 'damage',
        magnitude: Math.max(1, Number(payload.applied) || Number(payload.amount) || 0),
        tags: layers,
      });
      if (payload.targetId === this.state.playerId || payload.isPlayer) {
        this._emitCue('combat.player.hit', payload, {
          sourceEvent: 'combat:damage',
          sourceId: payload.attackerId,
          targetId: payload.targetId,
          material: payload.dominantLayer || layers[layers.length - 1] || 'damage',
          magnitude: Math.max(1, Number(payload.applied) || Number(payload.amount) || 0),
          tags: layers,
        });
      }
    }
    // Keep the established shield-collapse cue as the terminal receipt for this event; existing
    // headless checks and alert consumers use it as the authoritative break acknowledgement.
    if (payload.brokeShield) {
      this._emitCue('shield.collapse', payload, {
        sourceEvent: 'combat:damage',
        sourceId: payload.attackerId,
        targetId: payload.targetId,
        material: 'shield',
        magnitude: Math.max(1, Number(payload.applied) || Number(payload.amount) || 0),
      });
    }
    const killed = Number(payload.after && payload.after.hull) <= 0 && Number(payload.before && payload.before.hull) > 0;
    this._completeDoctrineCycle(payload.attackerId, payload.targetId, killed ? 'kill' : 'hit', payload);
  },

  _onDoctrineTelegraph(payload) {
    const sourceId = payload.entityId ?? payload.sourceId ?? null;
    const targetId = payload.targetId ?? null;
    const doctrineId = payload.doctrineId || null;
    if (sourceId == null || targetId == null) return;
    const exact = isRequiredDoctrineDangerTell(payload, this.state?.playerId);
    if (exact && doctrineTellPresentationTick(this.state, payload) > payload.tick + payload.durationTicks) return;
    const current = this.state?.entities?.get(sourceId);
    const source = exact ? resolveDoctrineDangerTellSource(this.state, payload) : current;
    const enriched = { ...payload, position: source?.pos ?? payload.position ?? null,
      ...(exact ? { direction: { x: payload.targetX - source.pos.x, z: payload.targetZ - source.pos.z } } : {}) };
    const d = source?.data;
    const job = d?.runCohort === 'survival' && payload.phase !== 'incoming_mass'
      ? enemyTellJobFor(d) : null;
    const hull = job && ENEMY_HULL_TELL[payload.kind] ? payload.kind : null;
    const accessibilityText = hull ? ENEMY_HULL_TELL[hull].answer : ENEMY_JOB_WORDS[job]?.answer;
    if (!isLiveDoctrineId(doctrineId)) {
      // Pack and area-control tells do not own a four-stage presentation
      // cycle. Use only the ordinary, budgeted setup voice for their warning.
      if (job && targetId === this.state?.playerId && source.alive !== false) {
        this._emitCue('combat.doctrine.setup', enriched, {
          sourceEvent: 'ai:telegraph', sourceId, targetId, material: 'doctrine',
          sequence: payload.tick ?? currentTick(this.state), tags: [job, 'setup'], accessibilityText,
        });
      }
      return;
    }
    const grammar = grammarForDoctrine(doctrineId);
    const cycle = {
      sourceId, targetId, doctrineId, grammar,
      actionEmitted: false,
      outcomeEmitted: false,
      breakEmitted: false,
      withdrawEmitted: false,
      lastPhase: payload.phase || null,
      startedTick: exact ? payload.tick : currentTick(this.state),
      dangerTell: exact ? payload : null,
    };
    if (!exact || !current || current.occupantGeneration === payload.sourceGeneration) {
      this._doctrineCycles.set(sourceId, cycle);
    }
    const common = {
      sourceEvent: 'ai:telegraph',
      sourceId,
      targetId,
      material: 'doctrine',
      sequence: cycle.startedTick,
    };
    this._emitCue('combat.doctrine.setup', enriched, {
      ...common,
      accessibilityText,
      tags: [doctrineId, grammar.shape, 'setup', ...(job ? [job] : []), ...(hull ? [hull] : [])],
    });
    // Packet 02: a telegraph being read must outlive an ordinary explosion in the shared VFX pools.
    // vfxAdmissionPriority honours an explicit admissionPriority; ours rises with consequence and
    // time-to-contact and is highest when the tell is aimed at the player.
    const durationTicks = Math.max(1, Number(payload.durationTicks) || grammar.telegraphTicks);
    this._emitCue('combat.doctrine.telegraph', {
      ...enriched,
      admissionPriority: telegraphAdmissionPriority({
        kind: grammar.telegraphKind,
        elapsedTicks: 0,
        durationTicks,
        onPlayer: !!(this.state && targetId === this.state.playerId),
      }),
    }, {
      ...common,
      magnitude: durationTicks,
      tags: [doctrineId, grammar.shape, grammar.telegraphKind, 'telegraph'],
    });
  },

  _onDoctrinePhase(payload) {
    const sourceId = payload.entityId ?? payload.sourceId ?? null;
    const cycle = sourceId == null ? null : this._doctrineCycles.get(sourceId);
    if (!cycle || cycle.doctrineId !== payload.doctrineId || cycle.targetId !== payload.targetId) return;
    const end = isDoctrineDangerTellEnd(payload, this.state?.playerId);
    if (end && (!cycle.dangerTell || !doctrineDangerTellEnds(cycle.dangerTell, payload))) return;
    const stage = doctrinePhaseStage(cycle.doctrineId, payload.phase);
    cycle.lastPhase = payload.phase || cycle.lastPhase;
    if (stage === 'break' && !cycle.breakEmitted) {
      cycle.breakEmitted = true;
      const source = end ? resolveDoctrineDangerTellSource(this.state, payload) : this.state?.entities?.get(sourceId);
      this._emitCue('combat.doctrine.break', { ...payload, position: source && source.pos || payload.position || null }, {
        sourceEvent: 'ai:doctrinePhase',
        sourceId,
        targetId: cycle.targetId,
        material: 'doctrine',
        sequence: cycle.startedTick,
        tags: [cycle.doctrineId, cycle.grammar.shape, payload.phase, payload.maneuverKind, 'break'].filter(Boolean),
      });
      return;
    }
    if (stage === 'withdraw' && cycle.breakEmitted && !cycle.withdrawEmitted) {
      this._emitDoctrineWithdraw(cycle, payload, 'ai:doctrinePhase');
    }
  },

  _onDoctrineWithdraw(payload) {
    const sourceId = payload.entityId ?? payload.sourceId ?? null;
    const cycle = sourceId == null ? null : this._doctrineCycles.get(sourceId);
    if (!cycle) return;
    this._emitDoctrineWithdraw(cycle, payload, 'ai:flee');
  },

  /**
   * CW-TELLS (INV-21 item 5): one Enemy Mind fact becomes one cue. Only decisions aimed at the
   * player speak (a mind plan against an NPC is still sim life, not a player tell), and the
   * pure mapper (src/presentation/enemyMindTells.js) decides which verbs earn words at all.
   */
  _onEnemyMindTell(kind, payload) {
    const playerId = this.state && this.state.playerId;
    if (playerId == null || payload.targetId !== playerId) return false;
    const tell = enemyMindTell({ ...payload, kind });
    if (!tell) return false;
    const source = this.state && this.state.entities && this.state.entities.get(payload.entityId);
    if (!source || source.alive === false || !source.pos) return false;
    return this._emitCue('combat.mind.tell', {
      ...payload,
      position: source.pos,
    }, {
      sourceEvent: `ai:mind:${kind}`,
      sourceId: payload.entityId,
      targetId: payload.targetId,
      material: 'doctrine',
      // One verb per hull may speak inside the window; a different decision speaks at once.
      sequence: `${payload.entityId}:${tell.tellId}`,
      accessibilityText: tell.sentence || undefined,
      tags: ['mind', tell.tellId, payload.verb, tell.mistake].filter(Boolean),
    });
  },

  _emitDoctrineWithdraw(cycle, payload, sourceEvent) {
    if (!cycle || cycle.withdrawEmitted) return false;
    cycle.withdrawEmitted = true;
    const source = this.state && this.state.entities && this.state.entities.get(cycle.sourceId);
    this._emitCue('combat.doctrine.withdraw', { ...payload, position: source && source.pos || payload.position || null }, {
      sourceEvent,
      sourceId: cycle.sourceId,
      targetId: cycle.targetId,
      material: 'doctrine',
      sequence: cycle.startedTick,
      tags: [cycle.doctrineId, cycle.grammar.shape, payload.phase, payload.reason, 'withdraw'].filter(Boolean),
    });
    this._doctrineCycles.delete(cycle.sourceId);
    return true;
  },

  _onCombatFire(payload) {
    const sourceId = payload.ownerId ?? payload.sourceId ?? null;
    const cycle = sourceId == null ? null : this._doctrineCycles.get(sourceId);
    this._emitDoctrineAction(cycle, { ...payload, pos: payload.origin || payload.pos }, 'combat:fire');
  },

  _onCombatActionStarted(payload) {
    const sourceId = payload.actorId ?? null;
    const cycle = sourceId == null ? null : this._doctrineCycles.get(sourceId);
    if (!cycle || cycle.doctrineId !== 'tether_control_raider' || payload.actionId !== 'action_attach') return;
    const targetId = payload.target && payload.target.entityId;
    if (targetId != null && targetId !== cycle.targetId) return;
    this._emitDoctrineAction(cycle, payload, 'combat:actionStarted');
  },

  _onCombatActionLifecycle(sourceEvent, payload) {
    const host = this._combatActionAudioHost || (this._combatActionAudioHost = {
      state: this.state,
      _combatActionLog: this._combatActionLog || [],
      _combatActionLastTick: this._combatActionLastTick || Object.create(null),
      play: (recipeId, opts) => {
        this.bus.emit('audio:cue', {
          id: recipeId,
          cueId: recipeId,
          importance: opts && opts.gain,
          playerRelevance: 1,
          position: opts && opts.position || null,
          reducedMotionKept: true,
        });
      },
    });
    host.state = this.state;
    if (!host._combatActionLog) host._combatActionLog = this._combatActionLog || [];
    const record = requestCombatActionAudio(host, sourceEvent, payload, currentTick(this.state));
    this._combatActionLog = host._combatActionLog;
    this._combatActionLastTick = host._combatActionLastTick;
    return record;
  },

  _onCounterTether(payload) {
    const cueId = payload.kind === 'line_cut'
      ? 'massline.counter_tether.cut'
      : payload.kind === 'overload_dash'
        ? 'massline.counter_tether.overload'
        : null;
    if (!cueId || payload.actorId == null || payload.attachmentId == null) return false;
    const source = this.state && this.state.entities && this.state.entities.get(payload.actorId);
    return this._emitCue(cueId, { ...payload, pos: source && source.pos || payload.pos || null }, {
      sourceEvent: 'ai:counterTether',
      sourceId: payload.actorId,
      targetId: payload.targetId,
      material: 'massline',
      sequence: payload.threatId || `${payload.actorId}:${payload.attachmentId}:${payload.readyTick}`,
      tags: ['counter_tether', payload.kind, payload.actionId, 'response_window'].filter(Boolean),
    });
  },

  _onTetherAttached(payload) {
    const playerId = this.state && this.state.playerId;
    const onYou = playerId != null && payload.targetId === playerId && payload.actorId !== playerId;
    this._emitCue(onYou ? 'tether.line_on_you' : 'tether.attach', payload, {
      sourceEvent: 'tether:attached',
      sourceId: payload.actorId,
      targetId: payload.targetId,
      material: 'massline',
    });
    const target = this.state && this.state.entities && this.state.entities.get(payload.targetId);
    if (target && target.data && target.data.isChunk) {
      this._emitCue('mining.chunk.mass_engaged', payload, {
        sourceEvent: 'tether:attached',
        sourceId: payload.actorId,
        targetId: payload.targetId,
        material: 'bulk_chunk',
        magnitude: Math.max(1, Number(target.data.bulkMassU) || Number(target.mass) || 1),
        sequence: payload.attachmentId ?? null,
        tags: ['tether', 'mass_engaged'],
      });
    }
    const cycle = payload.actorId == null ? null : this._doctrineCycles.get(payload.actorId);
    if (!cycle || cycle.doctrineId !== 'tether_control_raider' || cycle.targetId !== payload.targetId) return;
    // Attachment creation is the tether doctrine's first truthful control outcome. If a legacy
    // producer skipped combat:actionStarted, preserve the full receipt sequence without faking fire.
    this._emitDoctrineAction(cycle, payload, 'tether:attached');
    this._completeDoctrineCycle(payload.actorId, payload.targetId, 'attached', payload, 'tether:attached');
  },

  _emitDoctrineAction(cycle, payload, sourceEvent) {
    if (!cycle || cycle.actionEmitted) return false;
    cycle.actionEmitted = true;
    this._emitCue('combat.doctrine.action', payload, {
      sourceEvent,
      sourceId: cycle.sourceId,
      targetId: cycle.targetId,
      material: 'doctrine',
      sequence: cycle.startedTick,
      tags: [cycle.doctrineId, cycle.grammar.shape, payload.actionId || cycle.grammar.actionKind, 'action'],
    });
    return true;
  },

  _onProjectileNearMiss(payload) {
    this._emitCue('combat.near_miss', payload, {
      sourceEvent: 'projectile:nearMiss',
      sourceId: payload.ownerId,
      targetId: payload.targetId,
      material: payload.damageType || 'projectile',
      magnitude: Math.max(1, Number(payload.distance) || 1),
      sequence: payload.projectileId ?? null,
    });
    this._completeDoctrineCycle(payload.ownerId, payload.targetId, 'near_miss', payload);
  },

  _onEntityKilled(payload) {
    const targetId = payload.id ?? payload.targetId ?? payload.victimId ?? null;
    if (payload.killerId === this.state.playerId) {
      this._emitCue('combat.player.kill', payload, {
        sourceEvent: 'entity:killed',
        sourceId: payload.killerId,
        targetId,
        material: 'kill',
      });
    }
    this._completeDoctrineCycle(payload.killerId, targetId, 'kill', payload);
    this._clearDoctrineCyclesFor(targetId);
  },

  _completeDoctrineCycle(sourceId, targetId, outcome, payload, sourceEvent = null) {
    if (sourceId == null) return false;
    const cycle = this._doctrineCycles.get(sourceId);
    if (!cycle || (targetId != null && cycle.targetId !== targetId)) return false;
    if (cycle.outcomeEmitted) return false;
    cycle.outcomeEmitted = true;
    this._emitCue('combat.doctrine.aftermath', payload, {
      sourceEvent: sourceEvent || (outcome === 'near_miss' ? 'projectile:nearMiss' : outcome === 'kill' ? 'entity:killed' : 'combat:damage'),
      sourceId,
      targetId: cycle.targetId,
      material: 'doctrine',
      sequence: cycle.startedTick,
      tags: [cycle.doctrineId, cycle.grammar.shape, cycle.grammar.aftermathKind, outcome, 'aftermath'],
    });
    return true;
  },

  _clearDoctrineCyclesFor(entityId) {
    if (entityId == null || !this._doctrineCycles) return;
    this._doctrineCycles.delete(entityId);
    for (const [sourceId, cycle] of this._doctrineCycles) {
      if (cycle.targetId === entityId) this._doctrineCycles.delete(sourceId);
    }
  },

  _onTravelCruiseCharging(payload) {
    this._resumeTravel('cruise:charging', payload, payload.playerId ?? this.state.playerId);
    this._emitCue('travel.cruise.charging', payload, {
      sourceEvent: 'cruise:charging',
      sourceId: payload.playerId ?? this.state.playerId,
      material: 'cruise',
      sequence: currentTick(this.state),
      tags: ['cruise', 'charging'],
    });
  },

  _onTravelCruiseEngaged(payload) {
    this._emitCue('travel.cruise.engaged', payload, {
      sourceEvent: 'cruise:engaged',
      sourceId: payload.playerId ?? this.state.playerId,
      material: 'cruise',
      sequence: currentTick(this.state),
      tags: ['cruise', 'engaged'],
    });
  },

  _onTravelCruiseDropped(payload) {
    const cueId = cruiseDropCueId(payload.reason);
    const sourceId = payload.playerId ?? this.state.playerId;
    this._emitCue(cueId, payload, {
      sourceEvent: 'cruise:dropped',
      sourceId,
      material: 'cruise',
      sequence: currentTick(this.state),
      tags: ['cruise', payload.reason || 'unknown', payload.was || 'unknown'],
    });
    if (cueId === 'travel.cruise.interrupted') {
      this._travelRecoveryPending = { reason: payload.reason || 'interrupted', sequence: currentTick(this.state) };
    }
  },

  _onTravelGateRange(payload) {
    if (!payload.inRange || payload.gateId == null) return;
    this._emitCue('travel.gate.approach', payload, {
      sourceEvent: 'gate:range',
      sourceId: payload.shipId ?? this.state.playerId,
      targetId: payload.gateId,
      material: 'gate',
      sequence: payload.gateTo || payload.gateId,
      tags: ['approach', 'gate', payload.gateTo].filter(Boolean),
    });
  },

  _onTravelMembership(payload) {
    if (!(payload.noTeleport || payload.reason === 'free_flight')) return;
    const from = payload.previousSectorId || (this.state.world && this.state.world.currentSectorId) || null;
    const to = payload.sectorId || null;
    if (!to || from === to) return;
    const sequence = travelSequence(from, to, 'continuous');
    this._lastCorridorSequence = sequence;
    const sector = this.state.world && this.state.world.sectors && this.state.world.sectors[to];
    this._emitCue('travel.corridor.continuity', payload, {
      sourceEvent: 'world:membership',
      sourceId: this.state.playerId,
      targetId: to,
      material: 'corridor',
      sequence,
      tags: ['corridor', 'continuous', from, to, sectorPaletteTag(sector)].filter(Boolean),
    });
  },

  _onTravelJumpChargeStart(payload) {
    const from = this.state.world && this.state.world.currentSectorId || null;
    const to = payload.targetSectorId || null;
    const via = payload.via || 'gate';
    this._resumeTravel('jump:chargeStart', payload, to);
    const sequence = `${travelSequence(from, to, via)}@${currentTick(this.state)}`;
    this._travelCycle = {
      from,
      to,
      via,
      sequence,
      commitWindow: false,
      committed: false,
      entry: null,
      interdicted: false,
    };
    this._emitCue('travel.jump.aligning', payload, {
      sourceEvent: 'jump:chargeStart',
      sourceId: this.state.playerId,
      targetId: to,
      material: 'jump_drive',
      magnitude: Math.max(1, Number(payload.chargeNeeded) || 0),
      sequence,
      tags: ['alignment', via, from, to].filter(Boolean),
    });
  },

  _onTravelJumpChargeTick(payload) {
    const cycle = this._travelCycle;
    const progress = Number(payload.progress) || 0;
    if (!cycle || cycle.commitWindow || progress < 0.72) return;
    cycle.commitWindow = true;
    this._emitCue('travel.jump.commit_window', payload, {
      sourceEvent: 'jump:chargeTick',
      sourceId: this.state.playerId,
      targetId: cycle.to,
      material: 'jump_drive',
      magnitude: Math.max(1, progress),
      sequence: cycle.sequence,
      tags: ['commit', 'anticipation', cycle.via],
    });
  },

  _onTravelJumpCommitted(payload) {
    const cycle = this._travelCycle || {
      from: payload.from || null,
      to: payload.to || null,
      via: payload.via || 'jump',
      sequence: `${travelSequence(payload.from, payload.to, payload.via)}@${currentTick(this.state)}`,
      commitWindow: true,
      committed: false,
      entry: null,
      interdicted: false,
    };
    this._travelCycle = cycle;
    if (cycle.committed) return;
    cycle.committed = true;
    const enriched = { ...payload, position: payload.fromPos || payload.position || null };
    this._emitCue('travel.jump.committed', enriched, {
      sourceEvent: 'jump:start',
      sourceId: this.state.playerId,
      targetId: cycle.to,
      material: 'jump_drive',
      sequence: cycle.sequence,
      tags: ['commit', 'no_return', cycle.via, cycle.from, cycle.to].filter(Boolean),
    });
    this._emitCue('travel.transition.continuity', enriched, {
      sourceEvent: 'jump:start',
      sourceId: cycle.from,
      targetId: cycle.to,
      material: 'jump_drive',
      sequence: cycle.sequence,
      tags: ['continuity', cycle.via, cycle.from, cycle.to].filter(Boolean),
    });
  },

  _onTravelJumpFailed(payload) {
    const cycle = this._travelCycle;
    const targetId = cycle && cycle.to || null;
    const reason = payload.reason || 'unknown';
    const sequence = cycle && cycle.sequence || `failure@${currentTick(this.state)}`;
    this._emitCue('travel.jump.failed', payload, {
      sourceEvent: 'jump:chargeAbort',
      sourceId: this.state.playerId,
      targetId,
      material: 'jump_drive',
      sequence,
      tags: ['failure', jumpFailureTag(reason), reason],
    });
    this._travelRecoveryPending = { reason, sequence };
    this._travelCycle = null;
  },

  _onTravelSectorDiscovered(payload) {
    const to = payload.sectorId || null;
    const cycle = this._travelCycle;
    const from = cycle && cycle.from || this._lastTravelSectorId || null;
    if (!to || !from || to === from) return;
    const sequence = cycle && cycle.sequence || travelSequence(from, to, 'discovery');
    this._emitCue('travel.discovery.mapped', payload, {
      sourceEvent: 'sector:discovered',
      sourceId: this.state.playerId,
      targetId: to,
      material: 'discovery',
      sequence,
      tags: ['discovery', 'mapped', from, to].filter(Boolean),
    });
  },

  _onTravelSectorEnter(payload) {
    const sectorId = payload.sectorId || null;
    if (!sectorId) return;
    const continuous = !!(payload.continuous || payload.noTeleport);
    const cycle = this._travelCycle;
    if (!continuous && (!cycle || cycle.to !== sectorId)) {
      this._lastTravelSectorId = sectorId;
      return;
    }
    const sequence = continuous
      ? (this._lastCorridorSequence || travelSequence(null, sectorId, 'continuous'))
      : cycle.sequence;
    const player = this.state.entities && this.state.entities.get
      ? this.state.entities.get(this.state.playerId)
      : null;
    const heading = continuous && player && Number.isFinite(player.rot)
      ? player.rot
      : arrivalHeading(payload);
    const position = continuous && player && player.pos
      ? { x: player.pos.x, y: player.pos.y || 0, z: player.pos.z }
      : (payload.entryPoint || null);
    const enriched = {
      ...payload,
      position,
      heading,
      direction: { x: Math.cos(heading), z: Math.sin(heading) },
    };
    if (cycle && !continuous) cycle.entry = { sectorId, position, heading };
    this._emitCue('travel.arrival.oriented', enriched, {
      sourceEvent: 'sector:enter',
      sourceId: this.state.playerId,
      targetId: sectorId,
      material: 'arrival',
      sequence,
      tags: ['arrival', 'oriented', continuous ? 'continuous' : cycle.via],
    });
    // Deliberately a DIFFERENT audio-floor claim key than the oriented receipt above: both cues are
    // authored to be audible at the same arrival (the oriented layered landing AND the identity
    // voice), and a shared sourceEvent let the first receipt claim the travel audio floor and mute
    // the second — the identity stinger never reached the speakers.
    this._emitCue('travel.arrival.sector_identity', enriched, {
      sourceEvent: 'sector:enter:identity',
      sourceId: this.state.playerId,
      targetId: sectorId,
      material: 'sector',
      sequence,
      tags: ['arrival', 'sector_identity', sectorPaletteTag(payload.sector), payload.firstVisit ? 'first_visit' : 'return'].filter(Boolean),
    });
    this._lastTravelSectorId = sectorId;
  },

  _onTravelInterdiction(payload) {
    const cycle = this._travelCycle;
    if (cycle) cycle.interdicted = true;
    const sectorId = payload.sectorId || cycle && cycle.to || null;
    const enriched = { ...payload, position: payload.spawnPos || payload.position || null };
    this._emitCue('travel.interdiction.triggered', enriched, {
      sourceEvent: 'interdiction:triggered',
      sourceId: sectorId,
      targetId: this.state.playerId,
      material: 'interdiction',
      magnitude: Math.max(1, Number(payload.ambushCount) || 1),
      sequence: cycle && cycle.sequence || `${sectorId || 'unknown'}@${currentTick(this.state)}`,
      tags: ['interdiction', 'contested', `ambush_${Math.max(0, Number(payload.ambushCount) || 0)}`],
    });
  },

  _onTravelJumpArrive(payload) {
    const cycle = this._travelCycle;
    const sectorId = payload.sectorId || cycle && cycle.to || null;
    const contested = !!(payload.interdicted || cycle && cycle.interdicted);
    const cueId = contested ? 'travel.aftermath.contested' : 'travel.aftermath.clear';
    const enriched = { ...payload, position: payload.toPos || payload.position || null };
    this._emitCue(cueId, enriched, {
      sourceEvent: 'jump:arrive',
      sourceId: this.state.playerId,
      targetId: sectorId,
      material: 'arrival',
      magnitude: Math.max(1, Number(payload.ambushCount) || 0),
      sequence: cycle && cycle.sequence || `${sectorId || 'unknown'}@${currentTick(this.state)}`,
      tags: ['aftermath', contested ? 'contested' : 'clear', cycle && cycle.via].filter(Boolean),
    });
    if (contested) {
      this._travelRecoveryPending = { reason: 'interdiction', sequence: cycle && cycle.sequence || currentTick(this.state) };
    }
    this._travelCycle = null;
  },

  _resumeTravel(sourceEvent, payload, targetId) {
    const pending = this._travelRecoveryPending;
    if (!pending) return false;
    this._emitCue('travel.recovery.resumed', payload, {
      sourceEvent,
      sourceId: this.state.playerId,
      targetId: targetId ?? null,
      material: 'travel_recovery',
      sequence: pending.sequence,
      tags: ['recovery', 'resumed', pending.reason].filter(Boolean),
    });
    this._travelRecoveryPending = null;
    return true;
  },

  _resetTravelRuntime() {
    this._travelCycle = null;
    this._travelRecoveryPending = null;
    this._lastCorridorSequence = null;
    this._lastTravelSectorId = null;
  },

  _onMiningSurveyPulse(payload) {
    this._emitCue('mining.survey.pulse', payload, {
      sourceEvent: 'scan:pulse',
      sourceId: this.state.playerId,
      material: 'survey',
      sequence: currentTick(this.state),
    });
  },

  _onMiningSurveyResolved(payload) {
    const found = payload.found || {};
    // A classified signal result owns this scan cycle's return accent. The generic completion
    // remains audible for empty/resource-only sweeps without stacking underneath classification.
    if (Math.max(0, Number(payload.signalCount) || 0) > 0) return;
    this._emitCue('mining.survey.resolved', payload, {
      sourceEvent: 'scan:completed',
      sourceId: this.state.playerId,
      material: 'survey',
      magnitude: Math.max(1, Number(found.asteroids) || 0),
      sequence: payload.sectorId || currentTick(this.state),
      tags: [`asteroids_${Math.max(0, Number(found.asteroids) || 0)}`],
    });
  },

  _onMiningSignalResults(payload) {
    const primary = payload.primary || {};
    const position = payload.pos || primary.pos || null;
    const classification = payload.classification || primary.classification || 'unclassified_signal';
    const signalId = payload.signalId || payload.id || primary.id || null;
    this._emitCue('mining.survey.classified', { ...payload, position }, {
      sourceEvent: 'signal:scanResults',
      sourceId: this.state.playerId,
      targetId: primary.entityId ?? signalId,
      material: 'survey',
      magnitude: Math.max(1, Number(payload.total) || 1),
      sequence: signalId || payload.scannedAt || currentTick(this.state),
      tags: [classification, primary.sourceKind, primary.status, `signals_${Math.max(0, Number(payload.total) || 0)}`].filter(Boolean),
    });
  },

  _onHeliosClaimVisible(payload) {
    const state = this.state;
    const def = HELIOS_CLAIM_OPENING;
    if (state?.world?.currentSectorId !== def.sectorId || payload.sectorId !== def.sectorId
      || payload.visualEpoch !== heliosClaimVisualEpoch(state)) return false;
    const now = Number(state.simTime) || 0;
    if (!Number.isFinite(payload.atS) || now < payload.atS || now - payload.atS > 1) return false;
    const rock = state.entities?.get(payload.targetId);
    const player = state.entities?.get(state.playerId);
    if (!rock?.pos || rock.alive === false || rock.type !== 'asteroid' || !player?.pos
      || rock.data?.fieldId !== def.fieldId || rock.data?.activityObjectSlotId !== def.slotId
      || Math.hypot(player.pos.x - rock.pos.x, player.pos.z - rock.pos.z) > def.approachWU) return false;
    const record = richSeamOpportunityReadout(state, def.fieldId, def.slotId);
    if (!record || record.state !== 'open' || now >= record.expiresAtT
      || record.opportunityId !== def.opportunityId
      || payload.opportunityId !== record.opportunityId
      || (state.onboarding?.active === true && state.onboarding.finished !== true)) return false;
    // Existing bounded capture geometry follows this real rock. World-scoped repeats stay
    // below the player-lane threshold, so they never repeat the first accessible announcement.
    return this._emitCue('mining.survey.tracked', { position: { ...rock.pos } }, {
      sourceEvent: 'field:richSeamVisible', targetId: rock.id, material: 'survey',
      playerRelevance: payload.announce === true ? 0.88 : 0.72,
      sequence: `${payload.visualEpoch}:${payload.opportunityId}:${payload.atS}`,
      accessibilityText: 'Open rich face marked. Finish this rock for eight extra ore units.',
      tags: ['helios', 'rich-face', 'world-marker'],
    });
  },

  _onMiningSignalTracked(payload) {
    const position = payload.pos || payload.course && payload.course.pos || null;
    const signalId = payload.signalId || payload.id || null;
    this._emitCue('mining.survey.tracked', { ...payload, position }, {
      sourceEvent: 'signal:tracked',
      sourceId: this.state.playerId,
      targetId: payload.entityId ?? (payload.course && payload.course.targetEntityId) ?? signalId,
      material: 'survey',
      sequence: signalId || currentTick(this.state),
      tags: [payload.classification, payload.sourceKind, 'tracked'].filter(Boolean),
    });
  },

  _onMiningSignalInvestigated(payload) {
    const signalId = payload.signalId || payload.id || null;
    this._emitCue('mining.survey.investigated', payload, {
      sourceEvent: 'signal:investigated',
      sourceId: this.state.playerId,
      targetId: payload.entityId ?? signalId,
      material: 'survey',
      sequence: signalId || currentTick(this.state),
      tags: [payload.classification, payload.sourceKind, payload.outcome || 'investigated'].filter(Boolean),
    });
  },

  // FB-131 — the scanner speaks. A ghost that slips the net is already dead (alive=false) when
  // the event lands, so the mark anchors at its last-known position via an explicit position,
  // not a body lookup that would fail closed on the corpse.
  _onSurveyGhostEscaped(payload) {
    const entityId = payload.entityId ?? null;
    const ghost = entityId != null && this.state && this.state.entities && this.state.entities.get
      ? this.state.entities.get(entityId)
      : null;
    const gpos = ghost && ghost.pos;
    const position = payload.position || (gpos && Number.isFinite(gpos.x) && Number.isFinite(gpos.z)
      ? { x: gpos.x, y: Number.isFinite(gpos.y) ? gpos.y : 0, z: gpos.z }
      : null);
    this._emitCue('mining.survey.escaped', { ...payload, position }, {
      sourceEvent: 'scanner:ghostEscaped',
      sourceId: this.state.playerId,
      targetId: entityId,
      sequence: entityId ?? currentTick(this.state),
      tags: ['escaped'],
      accessibilityText: 'Contact escaped sensor range.',
    });
  },

  // A bearing counted toward a fix speaks at a pitch step per accepted ping — magnitude carries
  // the count, sequence keys the dedupe so step N+1 is a new cue while a replayed step N is not.
  // Never anchor the cue at the anomaly: until the required pings land, its position is hidden.
  _onSurveyBearing(sourceEvent, payload) {
    if (payload.accepted === false) return;
    const count = Math.max(1, Math.floor(Number(payload.sampleCount ?? payload.count) || 1));
    const key = payload.poiId ?? payload.requestId ?? payload.wreckId ?? payload.sectorId ?? 'fix';
    this._emitCue('mining.survey.bearing', payload, {
      sourceEvent,
      sourceId: this.state.playerId,
      magnitude: count,
      sequence: `${key}:${count}`,
      tags: ['bearing'],
      accessibilityText: count > 1 ? `Bearing ${count} acquired.` : 'Bearing acquired.',
    });
  },

  _onSurveyRevealed(sourceEvent, payload) {
    const entityId = payload.entityId ?? payload.wreckId ?? null;
    this._emitCue('mining.survey.revealed', payload, {
      sourceEvent,
      sourceId: this.state.playerId,
      targetId: entityId,
      sequence: `${sourceEvent}:${entityId ?? 'unknown'}`,
      tags: sourceEvent === 'scan:debrisCache' ? ['revealed', 'cache'] : ['revealed'],
      accessibilityText: sourceEvent === 'scan:debrisCache' ? 'Debris cache found.' : 'Wreck revealed.',
    });
  },

  _onMiningStart(payload) {
    const sourceId = payload.minerId ?? this.state.playerId;
    const targetId = payload.targetId ?? null;
    if (targetId == null) return;
    this._miningCycle = {
      sourceId,
      targetId,
      startedTick: currentTick(this.state),
      active: true,
      lastSeamQuality: null,
      fractureAnticipated: false,
    };
    this._emitCue('mining.extraction.locked', payload, {
      sourceEvent: 'mining:start',
      sourceId,
      targetId,
      material: 'mining_beam',
      sequence: this._miningCycle.startedTick,
    });
  },

  _onMiningStop(payload) {
    const cycle = this._miningCycle;
    if (!cycle || (payload.targetId != null && payload.targetId !== cycle.targetId)) return;
    cycle.active = false;
  },

  _onMiningTick(payload) {
    const cycle = this._miningCycle;
    if (!cycle) return;
    if (!cycle.fractureAnticipated) {
      const target = this.state && this.state.entities && this.state.entities.get(cycle.targetId);
      const data = target && target.data;
      const hp = Number(data && data.oreHP);
      const hpMax = Number(data && data.oreHPMax);
      if (hpMax > 0 && hp / hpMax <= 0.2) {
        cycle.fractureAnticipated = true;
        this._emitCue('mining.fracture.anticipation', payload, {
          sourceEvent: 'mining:tick',
          sourceId: cycle.sourceId,
          targetId: cycle.targetId,
          material: 'asteroid',
          magnitude: Math.max(0, 1 - hp / hpMax),
          sequence: cycle.startedTick,
          tags: ['fracture', 'imminent'],
        });
      }
    }
    const quality = seamQualityTag(payload);
    if (quality !== cycle.lastSeamQuality) {
      cycle.lastSeamQuality = quality;
      this._emitCue('mining.seam.quality', payload, {
        sourceEvent: 'mining:tick',
        sourceId: cycle.sourceId,
        targetId: cycle.targetId,
        material: 'seam',
        magnitude: Math.max(0.01, Number(payload.yieldMult) || 0.35),
        sequence: quality,
        tags: [quality],
      });
    }
  },

  _onMiningSeamReward(payload) {
    const cycle = this._miningCycle;
    const targetId = payload.asteroidId ?? (cycle && cycle.targetId) ?? null;
    if (targetId == null) return;
    this._emitCue('mining.seam.reward', payload, {
      sourceEvent: 'mining:seamHit',
      sourceId: (cycle && cycle.sourceId) ?? this.state.playerId,
      targetId,
      material: 'seam',
      sequence: targetId,
      tags: ['on_seam', 'reward'],
    });
  },

  _onMiningYield(payload) {
    this._lastMiningCargoTick = currentTick(this.state);
    if (payload.richCore) return;
    this._emitCue('mining.yield.collected', payload, {
      sourceEvent: 'mining:yield',
      sourceId: payload.minerId ?? this.state.playerId,
      targetId: this._miningCycle && this._miningCycle.targetId,
      material: 'ore',
      magnitude: Math.max(1, Number(payload.qty) || 1),
      sequence: payload.commodityId || currentTick(this.state),
      tags: [payload.commodityId, 'yield'].filter(Boolean),
    });
  },

  _onMiningFracture(payload) {
    const cycle = this._miningCycle;
    const sourceId = payload.minerId ?? (cycle && cycle.sourceId) ?? this.state.playerId;
    const targetId = payload.parentId ?? (cycle && cycle.targetId) ?? null;
    if (targetId == null) return;
    this._emitCue('mining.fracture.released', payload, {
      sourceEvent: 'asteroid:chunked',
      sourceId,
      targetId,
      material: 'asteroid',
      sequence: targetId,
      tags: ['fracture', 'chunks'],
    });
  },

  _onMiningRichCore(cueId, sourceEvent, payload) {
    const cycle = this._miningCycle;
    const targetId = payload.asteroidId ?? (cycle && cycle.targetId) ?? null;
    if (targetId == null) return;
    this._emitCue(cueId, payload, {
      sourceEvent,
      sourceId: payload.minerId ?? (cycle && cycle.sourceId) ?? this.state.playerId,
      targetId,
      material: 'rich_core',
      magnitude: Math.max(1, Number(payload.qty) || Number(payload.multiplier) || 1),
      sequence: targetId,
      tags: [payload.commodityId, cueId.split('.').at(-1)].filter(Boolean),
    });
  },

  // Rising edge into the amber vent band, and the overheat peg. mining.js owns the gauge, the HUD
  // words and the ore consequence; this owns the semantic audio + drill-UI voice for both edges.
  //
  // Because the adapters' semantic route resolves mining.vent.ready -> presentation.mining.vent_ready
  // -> sfx_vent_chime and mining.heat.overheated -> presentation.mining.heat_warning ->
  // sfx_mining_heat_warning, these cues play exactly the two samples mining.js used to emit as raw
  // audio:cue itself. Those raw emits are removed in the same change; keeping both would play each
  // sound twice. The HUD `alert` emits in mining.js STAY — neither cue id has a UI_CUES or CAPTIONS
  // entry in presentationAdapters, so the cue lanes here are audio+vfx only and would otherwise
  // leave the rhythm with no words at all.
  _onMiningHeatEdge(cueId, sourceEvent, payload) {
    // Only the player's actual crossing can spend the vent-ready cue and its cooldown.
    if (sourceEvent === 'mining:ventReady' && (payload.minerId !== this.state.playerId
      || !Number.isFinite(payload.pct) || !Number.isFinite(payload.bandLo)
      || payload.pct < payload.bandLo)) return;
    const cycle = this._miningCycle;
    // Overheat carries no pct (it is the peg by definition); vent-ready carries where in the band
    // the crossing happened, so adapters can scale the chime with how hot the pulse ran.
    const pct = Number.isFinite(payload.pct) ? payload.pct : 1;
    this._emitCue(cueId, payload, {
      sourceEvent,
      sourceId: payload.minerId ?? (cycle && cycle.sourceId) ?? this.state.playerId,
      targetId: (cycle && cycle.targetId) ?? null,
      magnitude: Math.max(1, pct * 100),
      tags: [payload.band, cueId.split('.').at(-1)].filter(Boolean),
    });
  },

  _onMiningBulkRequiresTether(payload) {
    this._emitCue('mining.chunk.tether_required', payload, {
      sourceEvent: 'mining:bulkRequiresTether',
      sourceId: this.state.playerId,
      targetId: payload.asteroidId,
      material: 'bulk_chunk',
      magnitude: Math.max(1, Number(payload.massU) || 1),
      sequence: payload.asteroidId ?? null,
      tags: [payload.commodityId, 'tether_required'].filter(Boolean),
    });
  },

  _onMiningPickupCollected(payload) {
    if (payload.collectorId !== this.state.playerId) return;
    if (payload.kind !== 'ore' && payload.kind !== 'cargo') return;
    if (successfulPickupAmount(payload) <= 0) return;
    this._lastMiningCargoTick = currentTick(this.state);
  },

  _onMiningCargoMass(payload) {
    const tick = currentTick(this.state);
    if (tick - this._lastMiningCargoTick > 2) return;
    const cargo = payload.cargo || {};
    const cap = Math.max(0, Number(cargo.capVolume) || 0);
    const used = Math.max(0, Number(payload.usedU) || Number(cargo.usedVolume) || 0);
    const ratio = cap > 0 ? Math.min(1, used / cap) : 0;
    const band = ratio >= 0.9 ? 'heavy' : ratio >= 0.6 ? 'loaded' : 'light';
    this._emitCue('mining.cargo.mass_settled', payload, {
      sourceEvent: 'cargo:massSettled',
      sourceId: this.state.playerId,
      targetId: this._miningCycle && this._miningCycle.targetId,
      material: 'cargo',
      magnitude: Math.max(1, Number(payload.massT) || Number(cargo.usedMass) || 0),
      sequence: band,
      tags: [band, `load_${Math.round(ratio * 10)}`],
    });
  },

  _onMiningCargoFull(payload) {
    const tick = currentTick(this.state);
    const activeMining = !!(this._miningCycle && this._miningCycle.active);
    if (!activeMining && tick - this._lastMiningCargoTick > 2) return;
    this._emitCue('mining.cargo.full', payload, {
      sourceEvent: 'cargo:full',
      sourceId: this.state.playerId,
      targetId: this._miningCycle && this._miningCycle.targetId,
      material: 'cargo',
      sequence: payload.commodityId || 'hold',
      tags: [payload.commodityId, 'full'].filter(Boolean),
    });
  },

  _onMiningFieldAftermath(payload) {
    if (payload.reason !== 'asteroid_destroyed') return;
    const band = fieldDepletionBand(payload.depleted);
    this._emitCue('mining.field.aftermath', payload, {
      sourceEvent: 'fieldDepletion:changed',
      sourceId: this.state.playerId,
      targetId: payload.fieldId || null,
      material: 'field',
      magnitude: Math.max(0, Number(payload.depleted) || 0),
      sequence: band,
      tags: [band, payload.sectorId].filter(Boolean),
    });
  },

  /**
   * A worked belt reopened a seam (world slow-clock regrowth). Reuse the existing field-memory cue
   * with a distinct sequence so the dust reads as "the field is back" without new HUD chrome.
   */
  _onMiningFieldRegrown(payload) {
    const band = fieldDepletionBand(payload.depleted);
    this._emitCue('mining.field.aftermath', payload, {
      sourceEvent: 'field:regrown',
      sourceId: this.state.playerId,
      targetId: payload.fieldId || null,
      material: 'field',
      magnitude: Math.max(1, Number(payload.rocks) || 1),
      sequence: 'regrowth',
      tags: ['regrowth', band, payload.sectorId].filter(Boolean),
    });
  },

  /**
   * A rich seam expired unclaimed, or its NPC reservation collapsed (owner_lost /
   * owner_invalidated). The live glint on its rock is now a lie — end it (worked seams end on
   * field:richSeamWorked). An in-sector miss is also player-visible: the bright ore reads
   * ordinary now. The line records on news:headline for the chronicler and publishes once —
   * cited — for the ticker; a miss in another sector is world bookkeeping, not news.
   */
  _onRichSeamMissed(payload) {
    endRichSeamGlint(this.state, payload);
    const sectorId = payload.sectorId || null;
    const currentSectorId = this.state && this.state.world && this.state.world.currentSectorId;
    if (sectorId && currentSectorId && sectorId !== currentSectorId) return;
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    const headline = 'The bright seam went cold — its ore reads ordinary rock now.';
    const stamp = Math.round(Number(payload.resolvedAtT) || Number(this.state && this.state.simTime) || 0);
    const eventId = `richSeam:missed:${payload.fieldId || ''}:${payload.activityObjectSlotId || ''}:${stamp}`;
    this.bus.emit('news:headline', {
      headline, text: headline, kind: 'rich-seam-missed',
      sectorId, fieldId: payload.fieldId || null,
      activityObjectSlotId: payload.activityObjectSlotId || null,
      reason: payload.reason || null,
      eventId,
    });
    this.bus.emit('news:publish', {
      // `source` is load-bearing twice: it cites the emit on the ticker record, and it marks
      // marketNews's re-broadcast as an echo so the chronicler's record filter drops it (the
      // direct headline above already holds the fact).
      id: eventId, text: headline, kind: 'rich-seam-missed', sectorId,
      source: 'field:richSeamMissed',
    });
  },

  _onMiningDrillWarning(payload) {
    const kind = classifyDrillWarning(payload.text);
    if (!kind) return;
    const cueId = kind === 'overheated' ? 'mining.heat.overheated'
      : kind === 'vent_ready' ? 'mining.vent.ready'
        : 'mining.cargo.full';
    this._emitCue(cueId, payload, {
      sourceEvent: 'drill:warn',
      sourceId: this.state.playerId,
      material: kind === 'cargo_full' ? 'cargo' : 'drill_heat',
      sequence: kind,
      tags: ['drill', kind],
    });
  },

  _onMiningDrillScan(payload) {
    this._emitCue('mining.drill.seismic_pulse', payload, {
      sourceEvent: 'drill:scanPulse',
      sourceId: this.state.playerId,
      targetId: this.state.drill && this.state.drill.asteroidId,
      material: 'drill_scan',
      magnitude: Math.max(1, Number(payload.contacts) || 0),
      sequence: this.state.drill && this.state.drill.scan && this.state.drill.scan.serial || currentTick(this.state),
      tags: ['seismic', `contacts_${Math.max(0, Number(payload.contacts) || 0)}`],
    });
  },

  _onMiningDrillContact(payload) {
    if (Number(payload.hpFrac) <= 0.02) return;
    const band = drillHardnessBand(payload.hardness);
    if (band === this._drillContactBand) return;
    this._drillContactBand = band;
    this._emitCue('mining.drill.contact', payload, {
      sourceEvent: 'drill:spark',
      sourceId: this.state.playerId,
      targetId: this.state.drill && this.state.drill.asteroidId,
      material: 'drill_contact',
      magnitude: Math.max(0.01, Number(payload.hardness) || 0),
      sequence: band,
      tags: [band, payload.type, payload.ore].filter(Boolean),
    });
  },

  /**
   * drill.js raises `drill:gasHit` immediately after a gas break — but only when there is a hull
   * to damage (`player && player.hullMax > 0`). Mirror exactly that predicate so the break handler
   * can tell whether the hazard cue is really coming.
   */
  _gasHitWillFollow() {
    const entities = this.state && this.state.entities;
    const player = entities && typeof entities.get === 'function' && this.state.playerId != null
      ? entities.get(this.state.playerId)
      : null;
    return !!(player && Number(player.hullMax) > 0);
  },

  _onDrillCargoFull(payload) {
    const targetId = this.state.drill && this.state.drill.asteroidId;
    const target = this.state.entities && targetId != null ? this.state.entities.get(targetId) : null;
    // Drill receipts carry tile coordinates in pos. World presentation needs the live rock's
    // position, as the yield/gas siblings do; never validate a col/row as a world-space point.
    this._emitCue('mining.cargo.full', { ...payload, pos: null, position: target && target.pos || null }, {
      sourceEvent: 'drill:cargoFull',
      sourceId: this.state.playerId,
      targetId,
      material: 'cargo',
      sequence: payload.commodityId || 'hold',
      tags: ['drill', payload.commodityId, 'full'].filter(Boolean),
    });
  },

  _onMiningDrillBreak(payload) {
    this._drillContactBand = null;
    // The old blanket `if (wasGas || wasVein) return` assumed a follow-up cue always claimed those
    // breaks. Neither follow-up is guaranteed: `drill:gasHit` needs a hull to damage, and
    // `drill:yield` does not fire when the rock budget is spent or the holds reject the unit — so
    // a breached pocket and a played-out vein could both break in complete silence.
    if (payload.wasGas) {
      if (this._gasHitWillFollow()) return true;
      // Pocket breached with nothing to damage. The hazard still happened; voice it as the hazard.
      return this._onMiningDrillGas({ ...payload, dmg: 0, pos: { col: payload.col, row: payload.row } });
    }
    // A vein break is no longer suppressed. The cell giving way and the ore registering in the
    // hopper are two different mechanical facts with two different sounds in law §5 (a break, then
    // the mineral tick); layering them is correct, and it closes the silent-vein-break hole in
    // every branch — paid, depleted, or holds-full.
    return this._emitCue('mining.drill.break', payload, {
      sourceEvent: 'drill:break',
      sourceId: this.state.playerId,
      targetId: this.state.drill && this.state.drill.asteroidId,
      material: 'drill_break',
      sequence: `${payload.col ?? 'x'}:${payload.row ?? 'x'}`,
      tags: [payload.type, 'break'].filter(Boolean),
    });
  },

  _onMiningDrillYield(payload) {
    const targetId = this.state.drill && this.state.drill.asteroidId;
    const target = this.state.entities && targetId != null ? this.state.entities.get(targetId) : null;
    this._emitCue('mining.drill.yield', { ...payload, position: target && target.pos || null }, {
      sourceEvent: 'drill:yield',
      sourceId: this.state.playerId,
      targetId,
      material: 'drill_yield',
      magnitude: Math.max(1, Number(payload.qty) || 1),
      sequence: payload.commodityId || currentTick(this.state),
      tags: [payload.commodityId, 'yield'].filter(Boolean),
    });
  },

  _onMiningDrillGas(payload) {
    this._drillContactBand = null;
    const targetId = this.state.drill && this.state.drill.asteroidId;
    const target = this.state.entities && targetId != null ? this.state.entities.get(targetId) : null;
    this._emitCue('mining.drill.gas_hazard', { ...payload, position: target && target.pos || null }, {
      sourceEvent: 'drill:gasHit',
      sourceId: this.state.playerId,
      targetId,
      material: 'drill_hazard',
      magnitude: Math.max(1, Number(payload.dmg) || 1),
      sequence: `${(payload.pos && payload.pos.col) ?? 'x'}:${(payload.pos && payload.pos.row) ?? 'x'}`,
      tags: ['gas', 'hazard'],
    });
  },

  _onMiningDrillEnd(payload) {
    this._drillContactBand = null;
    if (payload.reason !== 'aborted') return;
    this._emitCue('mining.drill.aborted', payload, {
      sourceEvent: 'drill:end',
      sourceId: this.state.playerId,
      targetId: payload.asteroidId ?? null,
      material: 'drill_abort',
      sequence: payload.asteroidId || currentTick(this.state),
      tags: ['aborted'],
    });
  },

  _onMiningDrillRetry(payload) {
    this._drillContactBand = null;
    this._emitCue('mining.drill.retry', payload, {
      sourceEvent: 'drill:retry',
      sourceId: this.state.playerId,
      targetId: payload.asteroidId ?? null,
      material: 'drill_retry',
      sequence: payload.asteroidId || currentTick(this.state),
      tags: ['retry'],
    });
  },

  _resetMiningRuntime() {
    this._miningCycle = null;
    this._lastMiningCargoTick = -Infinity;
    this._drillContactBand = null;
  },

  _onReleaseRated(payload) {
    // A snap and a lost target also emit a rating, with deliberate false. Those are
    // failures. Only a cut the pilot chose wears CLEAN CUT / RAZOR CUT.
    if (!payload || payload.deliberate !== true || payload.slackDrop) return;
    const cueId = RELEASE_CUE_BY_CLASSIFICATION[payload.classification];
    // "messy" maps to undefined → no recipe → _emitCue suppresses via missing_recipe, so messy
    // releases get no premium feedback, exactly as Prompt 03 requires.
    if (!cueId) return;
    this._emitCue(cueId, payload, {
      sourceEvent: 'tether:releaseRated',
      targetId: payload && payload.targetId,
      material: 'massline',
      magnitude: Math.max(1, finiteScore(payload && payload.releaseScore) * 100),
      tags: ['release', payload && payload.classification],
    });
  },

  _onClusterDetonate(payload) {
    const cueId = payload && payload.tier === 'cascade'
      ? 'fields.cluster_detonate.cascade'
      : 'fields.cluster_detonate';
    const count = Math.max(0, finiteScore(payload && payload.count));
    return this._emitCue(cueId, payload, {
      sourceEvent: 'fields:clusterDetonate',
      sourceId: payload ? (payload.ownerId ?? payload.sourceId ?? null) : null,
      targetId: payload ? (payload.primedId ?? null) : null,
      material: 'field',
      magnitude: Math.max(1, count),
      sequence: payload && payload.fieldId != null ? String(payload.fieldId) : null,
      tags: ['cluster', payload && payload.tier === 'cascade' ? 'cascade' : 'detonation',
        ...((payload && payload.kinds) || [])],
      accessibilityText: payload && payload.tier === 'cascade'
        ? `Mass cascade — ${count || 'multiple'} secondary consequences.`
        : `Cluster detonation — ${count || 'multiple'} secondary consequences.`,
    });
  },

  _onMasslineReleaseValidated(payload) {
    if (payload && payload.schema !== 'spaceface.masslineReleaseValidation.v1') return false;
    // RELEASE-TRUTH C1: Missed names a missed WINDOW, so a valid attempted solution must have
    // existed. An untargeted throw or cut is a lawful neutral release — the producer already
    // reports it as prediction.valid=false — not a failed aim, and it must not wear the
    // missed-window mark. A deliberately aimed release whose valid solution was off-window
    // still speaks; an on-solution release obviously stays silent too.
    const prediction = payload && payload.prediction;
    if (!prediction || prediction.valid !== true || prediction.onSolution !== false) return false;
    if (typeof payload.releaseId !== 'string' || !payload.releaseId.trim()) return false;
    if (payload.kind !== 'throw' && payload.kind !== 'self-sling') return false;

    const entities = this.state && this.state.entities;
    const playerId = this.state && this.state.playerId;
    const player = entities && typeof entities.get === 'function' && playerId != null
      ? entities.get(playerId)
      : null;
    const target = entities && typeof entities.get === 'function' && payload.entityId != null
      ? entities.get(payload.entityId)
      : null;
    if (!player || player.alive !== true || player.id !== playerId) return false;
    if (!target || target.alive !== true || target.id !== payload.entityId) return false;
    if (payload.kind === 'self-sling' && payload.entityId !== playerId) return false;
    if (payload.kind === 'throw' && payload.entityId === playerId) return false;

    // A validated gameplay receipt is still not presentation-control authority. Whitelist only
    // the mechanical fields this semantic cue may retain so injected importance/tags/dedupe keys
    // cannot turn a polite HUD fact into a critical cue or rewrite its release identity.
    const cuePayload = {
      schema: payload.schema,
      releaseId: payload.releaseId,
      kind: payload.kind,
      entityId: payload.entityId,
      releaseTick: payload.releaseTick,
      validatedTick: payload.validatedTick,
      prediction: payload.prediction,
      withinTolerance: payload.withinTolerance,
    };
    return this._emitCue('massline.release.missed', cuePayload, {
      sourceEvent: 'massline:releaseValidated',
      sourceId: playerId,
      targetId: payload.entityId,
      subsystemId: payload.kind,
      material: 'massline',
      magnitude: 1,
      sequence: payload.releaseId,
      tags: [payload.kind],
      playerRelevance: 0.88,
    });
  },

  _onScenarioBranchResolved(payload) {
    this._emitCue('scenario.branch.resolved', payload, {
      sourceEvent: 'scenario:branchResolved',
      sourceId: payload.scenarioId || null,
      targetId: resolveActorEntityId(this.state, 'evidence_spindle_47a'),
      material: 'branch',
      sequence: payload.branchId || null,
      tags: ['branch', payload.branchId].filter(Boolean),
      // Narrative, addressed to the player — same reasoning as _onScenarioBeat above.
      playerRelevance: 1,
    });
  },

  /**
   * A World Site component failed. `componentId` is the authoritative owner truth; the accessible
   * text is derived from it so a captions-only or greyscale player receives the same mechanical
   * fact the dimmed fixture carries.
   */
  _onWorldSiteFailure(payload) {
    const componentId = payload.componentId || null;
    if (!componentId) return false;
    return this._emitCue('world_site.damage', payload, {
      sourceEvent: 'worldSite:failureReceipt',
      sourceId: payload.siteId || null,
      targetId: componentId,
      subsystemId: componentId,
      material: 'world_site',
      sequence: payload.triggerId || (payload.receipt && payload.receipt.sequence) || null,
      tags: ['world_site', 'damage', payload.stageId].filter(Boolean),
      accessibilityText: worldSiteConditionText(worldSiteComponentLabel(payload.siteId, componentId), 'failed'),
      // Addressed to the player: it undoes work the player performed.
      playerRelevanceFloor: 0.9,
    });
  },

  /**
   * A World Site operation completed. Only transitions that actually restore a component are
   * surfaced as recovery — ordinary progress operations are not damage-recovery cues, and emitting
   * one per beam tick would be noise rather than a state change.
   */
  _onWorldSiteOperation(payload) {
    const componentId = payload.componentId || null;
    const receipt = payload.receipt || null;
    if (!componentId || !receipt || receipt.complete !== true) return false;
    // The receipt records amount/completion but not the state transition (that lives in
    // record.completedOperations), so recovery identity is resolved from MANIFEST truth: an
    // operation whose `from` set includes 'failed' is the authored recovery path. Everything else
    // is ordinary progress and is not a damage-recovery cue.
    const manifest = worldSiteManifestById(payload.siteId);
    const operation = manifest && (manifest.operations || []).find((candidate) => candidate.id === payload.operationId);
    if (!operation || !Array.isArray(operation.from) || !operation.from.includes('failed')) return false;
    return this._emitCue('world_site.recovery', payload, {
      sourceEvent: 'worldSite:operationReceipt',
      sourceId: payload.siteId || null,
      targetId: componentId,
      subsystemId: componentId,
      material: 'world_site',
      sequence: payload.operationId || receipt.sequence || null,
      tags: ['world_site', 'recovery', payload.stageId].filter(Boolean),
      accessibilityText: worldSiteConditionText(
        worldSiteComponentLabel(payload.siteId, componentId), operation.to || 'ready',
      ),
      // 0.88, NOT 0.9. presentationAdapters._applyAccessibility turns >= 0.9 into an ASSERTIVE
      // screen-reader interrupt (see MASSLINE_OBSERVER_PLAYER_RELEVANCE_FLOOR above). A restoration
      // is a payoff receipt, and interrupting a live combat warning to announce "Cathedral hull
      // restored." inverts the priority this leaf exists to protect. 0.88 is the codebase's
      // "player is the source" tier, which is exactly what a completed repair is. The damage cue
      // keeps 0.9 because it IS addressed to the player: it undid their work.
      playerRelevanceFloor: 0.88,
    });
  },

  /**
   * A carrier lost freight — lane2's violence spill or a raid's custody drop. The cue belongs on
   * the pod cloud, not the carrier: first live named pod, else the carrier's own position, else
   * no cue — a spill with no located body cannot be presented at any lane. The causer (the
   * attacker on a violence spill) is the source, so a player-inflicted spill infers participant
   * relevance while a raider's drop stays distance-tiered; the carrier stays the target — it is
   * who the incident happened to.
   */
  _onFreightCargoSpilled(payload) {
    const entities = this.state && this.state.entities;
    const get = (id) => (entities && typeof entities.get === 'function' && id != null ? entities.get(id) : null);
    let position = null;
    const located = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.z);
    const podIds = Array.isArray(payload.podIds) ? payload.podIds : [];
    for (const id of podIds) {
      const pod = get(id);
      if (pod && pod.alive !== false && located(pod.pos)) { position = pod.pos; break; }
    }
    if (!position) {
      const carrier = get(payload.carrierId);
      if (carrier && located(carrier.pos)) position = carrier.pos;
    }
    if (!position) return false;
    return this._emitCue('freight.cargo_spilled', { ...payload, position }, {
      sourceEvent: 'freight:cargoSpilled',
      targetId: payload.carrierId ?? null,
      material: 'freight',
      magnitude: Math.max(1, Number(payload.qty) || Number(payload.podCount) || podIds.length || 1),
      // Replayed pod sets merge; a second physical spill from the same manifest still answers.
      sequence: `${payload.custodyId ?? payload.manifestId ?? payload.carrierId ?? 'spill'}:${payload.cause ?? 'unknown'}:${[...new Set(podIds)].map(String).sort().join(',')}`,
      tags: ['freight', 'spill', payload.cause, payload.commodityId].filter(Boolean),
    });
  },

  _emitCue(cueId, payload, options = {}) {
    // Both deferred lanes (presentation:cue via emitDeferred, cueSuppressed via _suppress)
    // retain the payload object past the emit — an emitter whose record is pooled and
    // rewritten by its next emit would hand queued readers mutated fields. Snapshot the
    // top level here; nested refs stay fresh-per-emit literals by emitter contract.
    payload = payload && typeof payload === 'object' ? { ...payload } : payload;
    const recipe = getPresentationRecipe(cueId);
    if (!recipe) {
      return this._suppress(cueId, payload, options, 'missing_recipe');
    }
    const raw = {
      ...(payload || {}),
      id: cueId,
      // An emitter that KNOWS a cue is addressed to the player states it here; everything else
      // leaves it undefined and lets cueSchema.inferRelevance derive it from target/source identity
      // and distance. That inference is right for entity events and wrong for narrative.
      playerRelevance: options.playerRelevance ?? payload.playerRelevance ?? undefined,
      sourceId: options.sourceId ?? payload.sourceId ?? payload.attackerId ?? payload.ownerId ?? null,
      targetId: options.targetId ?? payload.targetId ?? payload.combatantId ?? null,
      subsystemId: options.subsystemId ?? payload.subsystemId ?? null,
      material: options.material || recipe.material,
      magnitude: options.magnitude ?? payload.magnitude ?? payload.applied ?? payload.amount ?? 1,
      importance: Math.max(recipe.importance, Number(payload.importance) || 0),
      sequence: options.sequence ?? payload.sequence ?? payload.attachmentId ?? null,
      tags: mergeTags(recipe.tags, options.tags, payload.tags),
      payload: payload || {},
    };
    const event = normalizePresentationEvent(raw, this.state, (this.state && this.state.simTime || 0) * 1000);
    // Applied AFTER normalization so it composes with, rather than pre-empts, inferRelevance: a
    // subscription that declares a floor guarantees its cue family clears the player-lane gate
    // without ever lowering a relevance the emitter stated or the identity inference earned.
    // See MASSLINE_OBSERVER_PLAYER_RELEVANCE_FLOOR. The `!(x >= floor)` form also catches NaN.
    const relevanceFloor = Number(options.playerRelevanceFloor);
    if (Number.isFinite(relevanceFloor) && !(event.playerRelevance >= relevanceFloor)) {
      event.playerRelevance = Math.min(1, Math.max(0, relevanceFloor));
    }
    event.recipeVersion = recipe.version;
    event.sourceEvent = options.sourceEvent || null;
    event.lanes = { ...recipe.lanes };
    event.budgets = { ...recipe.budgets };
    // PQ-023 family (e): owner-supplied noncolor / no-audio equivalent. Optional by design — the
    // adapter still falls back to its static CAPTIONS table, so the ~80 recipes outside this leaf
    // are untouched. An emitter that knows the specific mechanical fact (which component, which
    // transition) states it here rather than encoding it in a per-id lookup that cannot vary.
    const accessibilityText = options.accessibilityText ?? recipe.accessibilityText ?? null;
    if (accessibilityText) event.accessibilityText = String(accessibilityText);
    // Reduced-mode intent likewise travels with the cue when the recipe declares it.
    if (recipe.reducedMotionMode) event.reducedMotionMode = recipe.reducedMotionMode;
    if (recipe.reducedFlashMode) event.reducedFlashMode = recipe.reducedFlashMode;
    // FB-072 — the declared shape tier (silhouette/layout/signaturePrimitive) rides the cue so
    // the render record shows WHICH shape carried severity, not only how much was spent.
    if (recipe.shape) event.shape = recipe.shape;

    const suppressReason = this._suppressionReason(event, recipe);
    if (suppressReason) return this._suppress(cueId, payload, options, suppressReason, event);

    this._recordEmission(event, recipe);
    emitDeferred(this.bus, 'presentation:cue', event);
    return true;
  },

  _suppressionReason(event, recipe) {
    const tick = currentTick(this.state);
    this._pruneExpiredDedupeKeys(tick);
    const last = this._lastByDedupeKey.get(event.dedupeKey);
    if (last != null && tick - last.tick < recipe.dedupeWindowTicks) return 'dedupe_window';
    this._resetLaneCountsForTick(tick);
    // Dense-scene arbitration (PQ-023). Reservation, not arrival order: a critical cue may claim
    // the full lane cap, flavor may claim only the general pool, and `.none` placeholder lanes are
    // never charged. Totals are unchanged, so this is a no-op below saturation.
    return laneBudgetReason(recipe.lanes, isCriticalCue(event, recipe), this._laneCounts);
  },

  _recordEmission(event, recipe) {
    const tick = currentTick(this.state);
    this._resetLaneCountsForTick(tick);
    this._lastByDedupeKey.set(event.dedupeKey, {
      tick,
      expiresAt: tick + recipe.dedupeWindowTicks,
    });
    this._dedupePeakKeys = Math.max(this._dedupePeakKeys || 0, this._lastByDedupeKey.size);
    // Charge only the lanes this cue actually drives; `.none` placeholders cost nothing.
    chargeCueLanes(recipe.lanes, this._laneCounts);
    this._emitted++;
    this._lastCue = {
      tick,
      id: event.id,
      dedupeKey: event.dedupeKey,
      sourceEvent: event.sourceEvent,
    };
  },

  _suppress(cueId, payload, options, reason, event = null) {
    this._suppressed++;
    emitDeferred(this.bus, 'presentation:cueSuppressed', {
      id: cueId,
      reason,
      sourceEvent: options.sourceEvent || null,
      dedupeKey: event && event.dedupeKey || null,
      tick: currentTick(this.state),
      payload,
    });
    return false;
  },

  _resetLaneCountsForTick(tick) {
    if (this._laneTick === tick) return;
    this._laneTick = tick;
    this._laneCounts = {};
  },

  _pruneExpiredDedupeKeys(tick) {
    if (!this._lastByDedupeKey) return;
    if (tick < this._lastDedupeTick) {
      this._dedupeKeysPruned += this._lastByDedupeKey.size;
      this._lastByDedupeKey.clear();
      this._nextDedupeSweepTick = tick;
    }
    this._lastDedupeTick = tick;
    if (tick < this._nextDedupeSweepTick) return;
    this._nextDedupeSweepTick = tick + DEDUPE_SWEEP_INTERVAL_TICKS;
    this._dedupeSweepCount++;
    this._dedupeSweepScanned += this._lastByDedupeKey.size;
    this._dedupeSweepMaxEntries = Math.max(
      this._dedupeSweepMaxEntries || 0,
      this._lastByDedupeKey.size,
    );
    for (const [key, record] of this._lastByDedupeKey) {
      if (!record || record.expiresAt <= tick) {
        this._lastByDedupeKey.delete(key);
        this._dedupeKeysPruned++;
      }
    }
  },
};

function resolveActorEntityId(state, actorId) {
  const binding = state && state.scenario && state.scenario.actorBindings && state.scenario.actorBindings[actorId];
  return binding && binding.entityId != null ? binding.entityId : null;
}

// Prompt 03 — release classification → presentation cue. "messy" is deliberately absent so the
// orchestrator emits no cue for messy releases (no premium feedback).
const RELEASE_CUE_BY_CLASSIFICATION = Object.freeze({
  good: 'tether.release.good',
  clean: 'tether.release.clean',
  razor: 'tether.release.razor',
});

// INF-018 — break-reason → presentation cue. A chosen cut, a handoff, and leaving
// the line behind (dock, flight exit, sector) stay quiet: releaseRated owns the
// deliberate cut, and a boundary is not a snap. Overload is the line failing under
// its own load; severed is an external action interposed across it (hostile blade or
// specialist cut); endpoint is the far end ceasing to exist. Anything else unlisted
// keeps the generic break cue rather than going silent.
export const TETHER_BREAK_OVERLOAD_REASONS = Object.freeze(new Set([
  'threshold', 'overload', 'sustained-overload', 'catastrophic-overload', 'snap', 'integrity-failure',
]));
export const TETHER_BREAK_SEVERED_REASONS = Object.freeze(new Set([
  'ace_cut', 'specialist_cut', 'monofilament_sweep',
]));
export const TETHER_BREAK_ENDPOINT_REASONS = Object.freeze(new Set([
  'target_lost', 'controller_lost', 'endpoint_lost',
]));
// Not snaps: a chosen cut, a receiver taking the load, or the line left behind.
export const TETHER_BREAK_QUIET_REASONS = Object.freeze(new Set([
  'tether_cut', 'accepted', 'pilot', 'controller_attachment_limit',
  'controller_unavailable', 'flight_exit',
  'sector_exit', 'sector_enter', 'sector_changed',
  // Row 448: a capital plate tear hands the line to the freed slab (cut + re-latch) — the
  // tether:attached latch voices it; it is not a failed cable.
  'capital_plate_tear',
]));
export function tetherBreakCueForReason(reason) {
  if (TETHER_BREAK_QUIET_REASONS.has(reason)) return null;
  if (TETHER_BREAK_OVERLOAD_REASONS.has(reason)) return 'tether.break.overload';
  if (TETHER_BREAK_SEVERED_REASONS.has(reason)) return 'tether.break.severed';
  if (TETHER_BREAK_ENDPOINT_REASONS.has(reason)) return 'tether.break.endpoint';
  return 'tether.break';
}

/** Who the break cue is about. A sever's actorId is the cutter, not the line. */
export function tetherBreakCueSourceId(state, payload) {
  const pid = state && state.playerId;
  const sever = !!(payload && TETHER_BREAK_SEVERED_REASONS.has(payload.reason));
  if (payload && pid != null && (
    payload.ownerId === pid || payload.controllerId === pid || payload.targetId === pid
  )) return pid;
  if (sever && payload && (payload.ownerId != null || payload.controllerId != null)) {
    return payload.ownerId != null ? payload.ownerId : payload.controllerId;
  }
  return payload && payload.actorId;
}

// SF-023 — the committed-blade read is its own cue: the banner/marker voice names an inbound
// cut on the line, while the generic kinds keep the umbrella swing-threat voice.
export function masslineThreatCueId(kind) {
  return kind === 'hostile-sweep-commit' ? 'massline.threat.sweep_commit' : 'massline.threat';
}

function finiteScore(value) {
  return Number.isFinite(value) ? value : 0;
}

/**
 * Human-readable component name for accessible text. Prefers the authored manifest label; falls
 * back to a de-slugged component id so an unlisted site still speaks a sensible caption rather
 * than a raw identifier.
 */
function worldSiteComponentLabel(siteId, componentId) {
  const manifest = worldSiteManifestById(siteId);
  const component = manifest && (manifest.components || []).find((candidate) => candidate.id === componentId);
  if (component && component.label) {
    const label = String(component.label);
    return label === label.toUpperCase() ? titleCaseWords(label.toLowerCase()) : label;
  }
  return titleCaseWords(String(componentId || '').replace(/_/g, ' '));
}

function titleCaseWords(text) {
  const trimmed = text.trim();
  if (!trimmed) return 'Site component';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function mergeTags(...groups) {
  const out = [];
  const seen = new Set();
  for (const group of groups) {
    if (!Array.isArray(group)) continue;
    for (const tag of group) {
      if (typeof tag !== 'string' || !tag || seen.has(tag)) continue;
      seen.add(tag);
      out.push(tag);
    }
  }
  return out;
}

function currentTick(state) {
  return state && Number.isFinite(state.tick) ? Math.trunc(state.tick) : 0;
}

// PQ-133.04 R4 — receipt identity for the bounce cue's dedupe key: projectile, contact tick and
// the quantized contact point. The same continuation published twice lands on one key; a second,
// different bank in the same tick lands on another. Stable string, no floats beyond the receipt's
// own quantized values.
function bounceContinuationSequence(payload) {
  const receipt = payload && payload.receipt;
  const point = receipt && receipt.point;
  return [
    payload && payload.projectileId,
    receipt && receipt.tick,
    point && point.x,
    point && point.z,
  ].map((part) => (part == null ? '-' : String(part))).join(':');
}

function emitDeferred(bus, type, payload) {
  if (bus && typeof bus.queue === 'function') bus.queue(type, payload);
  else if (bus && typeof bus.emit === 'function') bus.emit(type, payload);
}

