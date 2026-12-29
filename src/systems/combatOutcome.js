// BP-02.1/C9 Kills-Less-Central Outcomes.
//
// Observer-only combat receipts. Records one terminal outcome per hostile and emits seams that
// future economy/rep systems can consume; it never writes credits, cargo, rep, AI, or combat state.
// Kill records retain only compact semantic causality; the richer presentation receipt remains
// transient and never enters GameState.
import { aftermathChoices, applyAftermathChoice } from '../combat/aftermathChoices.js';
import { compactKillCausality, KillCause, playerThrowKind } from '../combat/killCausality.js';
import { selectionIsRecycled } from '../combat/targetIdentity.js';
import { occupantGenerationOf } from '../core/entity.js';
import { isLiveSurvivalRun } from '../core/runState.js';
import { isHostileToPlayer } from './scanner.js';
import { COMMODITY_NAME_BY_ID } from '../data/commodities.js';
import { shouldRunOnTick } from '../core/activityScheduler.js';
import { indexedShipLikeScan, indexedTypeScan, entityMembershipVersion } from '../world/livingWorldViews.js';

// Quiet latch skips the 4-tick shipLike flee-scan when no unrecalled flee candidates
// remain. Wakes on kill/flee/disable/surrender / spawn/destroy / save/sector/new-game /
// 0.5 s rescan.

/** Rescan while latched (0.5 s). Sim-time based so scripted tests that advance
 * simTime without matching tick cadence still re-evaluate forceFlee stamps. */
const COMBAT_OUTCOME_QUIET_RESCAN_S = 0.5;

/** Membership lanes for the quiet latch — the flee census reads shipLike only. */
const COMBAT_OUTCOME_QUIET_LANES = ['shipLike'];

function publishCombatOutcomeQuiet(state, latched) {
  if (!state) return;
  const rt = state.combatOutcomeRuntime || (state.combatOutcomeRuntime = {});
  rt.quietLatched = !!latched;
}

const STATE_VERSION = 2;
const MAX_OUTCOMES = 64;
const DISABLE_OUTCOME_SUBSYSTEMS = new Set([
  'subsystem_drive',
  'subsystem_weapon',
  'subsystem_tether_spool',
  'subsystem_power',
]);

function ensureState(state) {
  if (!state.combatOutcome || typeof state.combatOutcome !== 'object') {
    state.combatOutcome = { schemaVersion: STATE_VERSION, outcomes: [], byEntity: {} };
  }
  if (!Array.isArray(state.combatOutcome.outcomes)) state.combatOutcome.outcomes = [];
  if (!state.combatOutcome.byEntity || typeof state.combatOutcome.byEntity !== 'object') {
    state.combatOutcome.byEntity = {};
  }
  state.combatOutcome.schemaVersion = STATE_VERSION;
  return state.combatOutcome;
}

function playerTeam(state) {
  const player = state && state.entities && state.entities.get && state.entities.get(state.playerId);
  return player && player.team != null ? player.team : 0;
}

function entityFor(state, entityId) {
  return state && state.entities && state.entities.get ? state.entities.get(entityId) : null;
}

function isShipLike(entity, payload = null) {
  const type = (entity && entity.type) || (payload && payload.type);
  return type === 'ship' || type === 'drone';
}

function isCandidate(entity, state, payload = null) {
  const id = entity && entity.id != null ? entity.id : payload && payload.id;
  if (id == null || id === state.playerId) return false;
  if (!isShipLike(entity, payload)) return false;
  if (!entity) return !!(payload && payload.killerId === state.playerId);
  const team = playerTeam(state);
  const data = entity.data || {};
  const ai = data.ai || {};
  if (isHostileToPlayer(entity, team, state)) return true;
  if (ai.forceFlee || ai.fsm === 'flee' || ai.fsm === 'surrender') return true;
  if (Array.isArray(ai.hostileTeams) && ai.hostileTeams.includes(team)) return true;
  if (data.encounter) return true;
  return false;
}

// The compact destruction record does not store a tag. The sentence reads the live
// receipt at speak time (playerThrowKind) and does not write a new causality field.
function killedOutcomeText(label, destruction, thrownVerb) {
  const cause = destruction && destruction.cause;
  // The Rope or telekinesis says so. A hull ram, and a crash nobody threw, keep the old line.
  // Attribution, cause, and surface stay as compactKillCausality wrote them.
  if (thrownVerb && destruction?.playerCaused) {
    const stem = cause === KillCause.TERRAIN_COLLISION
      ? `${label} smashed against terrain`
      : `${label} destroyed in a collision`;
    return thrownVerb === 'telekinesis'
      ? `${stem}, wrecked by your telekinesis.`
      : `${stem}, wrecked by your thrown mass.`;
  }
  switch (cause) {
    case KillCause.TERRAIN_COLLISION: return `${label} smashed against terrain.`;
    case KillCause.SHIP_COLLISION: return `${label} destroyed in a collision.`;
    case KillCause.EXPLOSIVE: return `${label} detonated.`;
    case KillCause.KINETIC: return `${label} destroyed by weapons fire.`;
    default: return `${label} destroyed.`;
  }
}

function outcomeText(record, thrownVerb) {
  const label = record.label || record.victimClass || 'target';
  switch (record.outcome) {
    case 'fled': return `${label} fled the fight.`;
    case 'disabled': return `${label} disabled; capture window open.`;
    case 'surrendered': return `${label} surrendered.`;
    case 'killed': return killedOutcomeText(label, record.destruction, thrownVerb);
    default: return `${label} resolved.`;
  }
}

// The life a kill fact names, when the lane stamped one: the committed
// snapshot's cueTargetGeneration, or the payload's own occupant/target stamp.
function killPayloadGeneration(payload) {
  if (!payload) return null;
  for (const generation of [payload.cueTargetGeneration, payload.targetGeneration, payload.occupantGeneration]) {
    if (Number.isSafeInteger(generation) && generation > 0) return generation;
  }
  return null;
}

// Restore/reset sweeps retire bodies without a death: they never record a kill.
const KILL_RESET_REASONS = new Set(['save_restore', 'reset', 'game_reset', 'run_reset']);

// A replayed duplicate repeats its death fields verbatim; a later occupant's own
// death does not. The remembered identity lives beside the record (transient),
// so the durable outcome schema does not grow a field.
function killDeathIdentity(payload, id) {
  if (!payload) return null;
  const hasTime = payload.tick != null || payload.simTime != null;
  const pos = payload.pos;
  const hasPos = !!pos && Number.isFinite(pos.x) && Number.isFinite(pos.z);
  // Without a time or a place, two different deaths read identical; stay inert.
  if (!hasTime && !hasPos) return null;
  return [id, payload.killerId ?? '', payload.tick ?? '', payload.simTime ?? '',
    hasPos ? pos.x : '', hasPos ? pos.z : ''].join('|');
}
const killDeathIdentities = new WeakMap();

function sameOccupant(record, entity) {
  if (!record || !entity) return false;
  const live = occupantGenerationOf(entity);
  // Unstamped fixtures have no token on either side. A stamped receipt only matches
  // the body that still carries that token, so a recycled id is a different ship.
  if (record.occupantGeneration == null && live == null) return true;
  return record.occupantGeneration != null && record.occupantGeneration === live;
}

// A pick that still names a number now worn by a different living body follows the
// wreck marker. A free id or a corpse stays put. The same occupant stays put.
function retargetChosenOffRecycledHull(state, own, offer) {
  const chosen = own && own.chosen;
  if (!chosen || chosen.entityId == null) return;
  const entity = entityFor(state, chosen.entityId);
  if (!entity || entity.alive === false) return;
  const prior = own.byEntity ? own.byEntity[chosen.entityId] : null;
  if (prior && sameOccupant(prior, entity)) return;
  const nextId = offer && offer.targets ? offer.targets[chosen.id] : null;
  chosen.entityId = nextId != null && nextId !== entity.id ? nextId : null;
}

function wreckMarkerId(marker) {
  return marker?.markerId ?? marker?.id ?? null;
}

function sectorWreckMarkers(state, sectorId) {
  const bag = state && state.aftermathWrecks && state.aftermathWrecks.bySector;
  const list = bag && sectorId ? bag[sectorId] : null;
  if (!Array.isArray(list)) return [];
  return list.filter(marker => {
    if (wreckMarkerId(marker) == null || marker.playerWreck === true || marker.kind === 'player_wreck') return false;
    // Authored sites retain their canonical records after terminal salvage or destruction.
    if (marker.siteOutcome === 'exhausted' || marker.siteOutcome === 'destroyed') return false;
    return marker.salvagePool == null || Object.values(marker.salvagePool).some(quantity => Number(quantity) > 0);
  });
}

// The salvage target is the wreck marker once the victim body has left the entity
// store (the same marker lookup the presented context below uses). Before that
// settle the target is still the numeric victim id and the verb stays generic:
// this system publishes on entity:killed before the marker owner records the pool,
// so naming by victim id would flip the label mid-sequence. Nothing here changes
// the target, the choice ids, or their effects.
function salvageMarkerForTarget(wrecks, target) {
  if (target == null) return null;
  return wrecks.find(marker => wreckMarkerId(marker) === target) || null;
}

// Presentation only: the largest remaining pool line, ties broken by commodity id so
// the label is stable regardless of pool insertion order. No positive line (or an
// unknown commodity) names nothing, and the generic salvage label stands.
function topSalvageCommodityName(marker) {
  const pool = marker && marker.salvagePool;
  if (!pool || typeof pool !== 'object') return null;
  let topId = null;
  let topQty = 0;
  for (const [id, rawQty] of Object.entries(pool)) {
    const qty = Number(rawQty);
    if (!Number.isFinite(qty) || qty <= 0) continue;
    if (qty > topQty || (qty === topQty && (topId == null || String(id) < String(topId)))) {
      topId = id;
      topQty = qty;
    }
  }
  if (topId == null) return null;
  const name = COMMODITY_NAME_BY_ID.get(topId);
  if (typeof name !== 'string') return null;
  const cleaned = name.replace(/\s+/g, ' ').trim().slice(0, 80);
  return cleaned ? cleaned.toLowerCase() : null;
}

function compactRecord(state, entity, payload, outcome, reason, sourceEvent, entityId) {
  const data = entity && entity.data || {};
  // `entityId`/`sourceEvent` ride beside `payload` now — the callers used to mint a
  // `{ ...payload, entityId, sourceEvent }` literal per event just to carry these two
  // overrides; the field values are identical, nothing is spread.
  const mergedEntityId = entityId !== undefined ? entityId : (payload && payload.entityId);
  const id = entity && entity.id != null ? entity.id : mergedEntityId || (payload && payload.id);
  return {
    schemaVersion: STATE_VERSION,
    entityId: id,
    occupantGeneration: occupantGenerationOf(entity) ?? killPayloadGeneration(payload),
    outcome,
    reason: reason || outcome,
    tick: state.tick || 0,
    t: Number(state.simTime || 0),
    sectorId: state.world && state.world.currentSectorId || null,
    killerId: payload && payload.killerId != null ? payload.killerId : null,
    factionId: (entity && entity.factionId) || (payload && payload.factionId) || data.factionId || null,
    victimClass: (payload && payload.victimClass) || data.shipClass || data.class || (entity && entity.type) || null,
    label: data.name || data.shipName || data.callsign || data.callSign || (payload && payload.label) || null,
    bountyCr: Math.max(0, Math.round(Number((payload && payload.bountyCr) || data.bountyCr || 0) || 0)),
    sourceEvent: sourceEvent !== undefined ? sourceEvent : (payload && payload.sourceEvent || null),
    destruction: outcome === 'killed' ? compactKillCausality(payload, state.playerId) : null,
  };
}

export const combatOutcome = {
  name: 'combatOutcome',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._combatOutcomeQuiet = null;
    this._choiceSig = '';
    this._aftermathContextSig = '';
    this._unsubs = [];
    ensureState(this.state);

    this._onKilled = (payload) => {
      this._wakeCombatOutcomeQuiet();
      this._killed(payload || {});
    };
    this._onFlee = (payload) => {
      this._wakeCombatOutcomeQuiet();
      this._flee(payload || {});
    };
    this._onDisabled = (payload) => {
      this._wakeCombatOutcomeQuiet();
      this._disabled(payload || {});
    };
    this._onSurrendered = (payload) => {
      this._wakeCombatOutcomeQuiet();
      this._surrendered(payload || {});
    };
    this._onAftermathChoose = (payload) => {
      if (isLiveSurvivalRun(this.state)) return;
      const id = payload && (payload.choiceId != null ? payload.choiceId : payload.id);
      if (payload && Object.hasOwn(payload, 'targetIdentity')) this._publishAftermath('validate');
      const offer = this.state?.combatOutcome?.aftermath;
      if (payload && Object.hasOwn(payload, 'targetIdentity')) {
        const current = this._aftermathIdentity?.[id];
        if (!current || payload.targetIdentity !== current || !offer?.choices?.some(c => c.id === id)) {
          this._publishAftermath('stale');
          return;
        }
      }
      const chosen = applyAftermathChoice(this.state, id);
      if (!chosen) return;
      this._speakChoice(chosen);
      if (this.bus && typeof this.bus.emit === 'function') this.bus.emit('combat:aftermathChosen', chosen);
    };
    if (this.bus && typeof this.bus.on === 'function') {
      const resetOutcomes = () => {
        if (this.state) this.state.combatOutcome = { schemaVersion: STATE_VERSION, outcomes: [], byEntity: {} };
        this._choiceSig = '';
        this._wakeCombatOutcomeQuiet();
      };
      const onWreckSettled = (payload) => {
        if (payload?.sectorId && payload.sectorId === this.state?.world?.currentSectorId) this._publishAftermath();
      };
      this.bus.on('entity:killed', this._onKilled);
      this.bus.on('ai:flee', this._onFlee);
      this.bus.on('combat:subsystemDisabled', this._onDisabled);
      this.bus.on('combat:surrendered', this._onSurrendered);
      this._unsubs = [
        this.bus.on('entity:spawned', (payload) => this._onEntitySpawned(payload)),
        this.bus.on('entity:destroyed', (payload) => this._onEntityDestroyed(payload)),
        this.bus.on('aftermathWreck:completed', onWreckSettled),
        this.bus.on('aftermathWreck:retired', onWreckSettled),
        this.bus.on('save:loaded', () => this._wakeCombatOutcomeQuiet()),
        // Run boundary: byEntity dedup must not leak into the next game — entity ids recycle
        // (nextEntityId resets to 1), so stale dedup rows would silently drop new records.
        this.bus.on('game:new', resetOutcomes),
        this.bus.on('game:newGame', resetOutcomes),
        this.bus.on('sector:enter', () => {
          this._wakeCombatOutcomeQuiet();
          this._publishAftermath('sector:enter');
        }),
        // A card mounted in Adventure before the Crucible door resolves the moment the run
        // commits. Returning to Adventure republishes through the existing sector:enter hook.
        this.bus.on('run:started', () => this._publishAftermath('run:started')),
        this.bus.on('combat:aftermathChoose', this._onAftermathChoose),
        this.bus.on('custody:aftermathChanged', () => this._publishAftermath('custody')),
        // Flee stamps that land without an ai:flee emit (doctrine/fsm churn, surrender
        // escape, pacing pin release, pirate parley/disengage) — wake so the next 4-tick
        // scan records them on the same cadence as before.
        this.bus.on('combat:damage', () => this._wakeCombatOutcomeQuiet()),
        this.bus.on('ai:stateChange', () => this._wakeCombatOutcomeQuiet()),
        this.bus.on('surrender:escaped', () => this._wakeCombatOutcomeQuiet()),
        this.bus.on('difficulty:pinReleased', () => this._wakeCombatOutcomeQuiet()),
        this.bus.on('pirateParley:started', () => this._wakeCombatOutcomeQuiet()),
        this.bus.on('pirateParley:resolved', () => this._wakeCombatOutcomeQuiet()),
        this.bus.on('pirateDisengage:triggered', () => this._wakeCombatOutcomeQuiet()),
      ].filter(Boolean);
    }
  },

  update(_dt, state) {
    // Quiet open flight: every 4 ticks still walked shipLike for forceFlee/fsm:flee
    // stamps even when no unrecalled flee candidates remained (event path already
    // covers ai:flee). Quiet latch short-circuits that scan; wakes on combat
    // outcome seams / spawn·destroy / save·sector·new-game / 0.5 s rescan.
    const quiet = this._combatOutcomeQuiet;
    if (quiet) {
      const membership = entityMembershipVersion(state, COMBAT_OUTCOME_QUIET_LANES);
      const nowS = Number(state && state.simTime) || 0;
      if (membership != null
        && quiet.membership === membership
        && (nowS - (Number(quiet.armedSimT) || 0)) < COMBAT_OUTCOME_QUIET_RESCAN_S) {
        publishCombatOutcomeQuiet(state, true);
        return;
      }
    }

    if (state && state.ui && state.ui.docked === true) return;
    if (state && state.mode && state.mode !== 'flight') return;
    if (!shouldRunOnTick(state && state.tick, 'combatOutcome:scan', 4)) return;
    const own = ensureState(state);
    const list = indexedShipLikeScan(state);
    let recorded = 0;
    for (const entity of list) {
      if (!entity || !entity.alive) continue;
      // A recycled id still has the previous ship's receipt. Only that same occupant is settled.
      const prior = own.byEntity[entity.id];
      if (prior && sameOccupant(prior, entity)) continue;
      const ai = entity.data && entity.data.ai;
      if (ai && (ai.forceFlee || ai.fsm === 'flee') && isCandidate(entity, state)) {
        this._record(entity, null, 'fled', ai.forceFlee ? 'forceFlee' : 'fsm:flee', 'forceFlee', entity.id);
        recorded++;
      }
    }

    const membership = entityMembershipVersion(state, COMBAT_OUTCOME_QUIET_LANES);
    if (membership != null && recorded === 0) {
      this._combatOutcomeQuiet = {
        membership,
        armedSimT: Number(state.simTime) || 0,
      };
      publishCombatOutcomeQuiet(state, true);
    } else {
      this._combatOutcomeQuiet = null;
      publishCombatOutcomeQuiet(state, false);
    }
  },

  _wakeCombatOutcomeQuiet() {
    this._combatOutcomeQuiet = null;
  },

  _onEntitySpawned(payload) {
    if ((payload?.type ?? payload?.entity?.type) !== 'projectile') this._wakeCombatOutcomeQuiet();
    const id = payload && payload.id != null ? payload.id : null;
    const own = this.state && this.state.combatOutcome;
    const prior = id != null && own && own.byEntity ? own.byEntity[id] : null;
    if (!prior) return;
    const entity = payload && payload.entity ? payload.entity : entityFor(this.state, id);
    if (entity && !sameOccupant(prior, entity)) this._publishAftermath();
  },

  _onEntityDestroyed(payload) {
    if ((payload?.type ?? payload?.entity?.type) !== 'projectile') this._wakeCombatOutcomeQuiet();
    const id = payload && payload.id != null ? payload.id : null;
    const own = this.state && this.state.combatOutcome;
    if (id == null || !own || !own.byEntity || !own.byEntity[id]) return;
    // The remover already dropped the entity and set alive false. Republish so a chase
    // or a rescue does not stay up for a ship that has left. Do not mark the body dead.
    this._publishAftermath();
  },

  _killed(payload) {
    if (payload && KILL_RESET_REASONS.has(payload.reason)) return;
    const entity = entityFor(this.state, payload.id);
    const generation = killPayloadGeneration(payload);
    const liveGeneration = entity ? occupantGenerationOf(entity) : null;
    if (generation != null && liveGeneration != null && liveGeneration !== generation) {
      // The fact names a life the recycled id no longer carries. Record it
      // against the dead life alone, never the replacement occupant: a
      // replayed duplicate then dedupes on the recorded life instead of
      // killing the new ship, and the new ship's own death still records.
      if (!isCandidate(null, this.state, payload)) return;
      this._record(null, payload, 'killed', 'entity:killed', 'entity:killed');
      return;
    }
    if (generation == null && entity) {
      // Unstamped fact: a verbatim replay of the recorded death arriving
      // after the id changed hands is a duplicate, not the replacement's end.
      const prior = this.state.combatOutcome?.byEntity?.[payload.id];
      if (prior && (prior.outcome === 'killed' || prior.dead === true) && !sameOccupant(prior, entity)
        && killDeathIdentities.get(prior) != null
        && killDeathIdentities.get(prior) === killDeathIdentity(payload, payload.id)) return;
    }
    if (!isCandidate(entity, this.state, payload)) return;
    this._record(entity, payload, 'killed', 'entity:killed', 'entity:killed');
  },

  _flee(payload) {
    const entityId = payload.entityId != null ? payload.entityId : payload.id;
    const entity = entityFor(this.state, entityId);
    if (!entity || !isCandidate(entity, this.state, payload)) return;
    this._record(entity, payload, 'fled', 'ai:flee', 'ai:flee', entityId);
  },

  _disabled(payload) {
    // The combat kernel names the damaged combatant `targetId`; retain the older aliases for
    // authored/test emitters that predate that live event contract.
    const entityId = payload.targetId != null
      ? payload.targetId
      : payload.entityId != null ? payload.entityId : payload.id;
    const subsystemId = String(payload.subsystemId || '');
    if (!DISABLE_OUTCOME_SUBSYSTEMS.has(subsystemId)) return;
    const entity = entityFor(this.state, entityId);
    if (!entity || !isCandidate(entity, this.state, payload)) return;
    this._record(entity, payload, 'disabled', subsystemId, 'combat:subsystemDisabled', entityId);
  },

  _surrendered(payload) {
    const entityId = payload.entityId != null ? payload.entityId : payload.id;
    const entity = entityFor(this.state, entityId);
    if (!entity || !isCandidate(entity, this.state, payload)) return;
    this._record(entity, payload, 'surrendered', 'combat:surrendered', 'combat:surrendered', entityId);
  },

  _record(entity, payload, outcome, reason, sourceEvent, entityId) {
    const state = this.state;
    const own = ensureState(state);
    // Same merged `entityId || id` the old `{ ...payload, entityId }` literal produced.
    const mergedEntityId = entityId !== undefined ? entityId : (payload && payload.entityId);
    const id = entity && entity.id != null ? entity.id : mergedEntityId || (payload && payload.id);
    if (id == null) return null;
    const prior = own.byEntity[id];
    if (prior && entity && !sameOccupant(prior, entity)) {
      // The number was recycled. The old receipt stays out of the new ship's verbs.
      const priorIndex = own.outcomes.indexOf(prior);
      if (priorIndex >= 0) own.outcomes.splice(priorIndex, 1);
      delete own.byEntity[id];
    } else if (prior) {
      // A later death marks this same body. A despawn does not set dead.
      // The receipt stays one object, but this death is now the latest salvage.
      if (sourceEvent === 'entity:killed') {
        prior.dead = true;
        // A death landing on an earlier receipt (fled/disabled first) is still
        // this life's death identity for later duplicate rejection.
        if (payload) {
          const identity = killDeathIdentity(payload, id);
          if (identity != null && !killDeathIdentities.has(prior)) killDeathIdentities.set(prior, identity);
        }
        // A trimmed receipt is still in byEntity and would block this death. Put it
        // back at the end so the latest destruction is the salvage again.
        const priorIndex = own.outcomes.indexOf(prior);
        if (priorIndex >= 0) own.outcomes.splice(priorIndex, 1);
        own.outcomes.push(prior);
        if (own.outcomes.length > MAX_OUTCOMES) {
          own.outcomes.splice(0, own.outcomes.length - MAX_OUTCOMES);
        }
      }
      this._publishAftermath();
      return null;
    }
    const record = compactRecord(state, entity, payload, outcome, reason, sourceEvent, entityId);
    own.byEntity[id] = record;
    if (outcome === 'killed' && payload) {
      const identity = killDeathIdentity(payload, id);
      if (identity != null) killDeathIdentities.set(record, identity);
    }
    own.outcomes.push(record);
    if (own.outcomes.length > MAX_OUTCOMES) own.outcomes.splice(0, own.outcomes.length - MAX_OUTCOMES);
    if (this.bus && typeof this.bus.emit === 'function') {
      // Transient receipt only: the mirror can retire the victim and clear its target before
      // replaying this event. Preserve the selected exact life and both positions at the outcome,
      // without changing the durable compact combat-outcome/save schema.
      const player = entityFor(state, state.playerId), generation = occupantGenerationOf(entity);
      const victimPos = entity?.pos, playerPos = player?.pos;
      const selected = entity && state.entities?.get?.(entity.id) === entity
        && state.player?.targetId === entity.id && !selectionIsRecycled(state, entity)
        && Number.isSafeInteger(generation) && generation > 0
        && [victimPos?.x, victimPos?.z, playerPos?.x, playerPos?.z].every(Number.isFinite);
      const receipt = selected ? { ...record, observedSelection: {
        entityId: entity.id, occupantGeneration: generation,
        pos: { x: victimPos.x, z: victimPos.z }, playerPos: { x: playerPos.x, z: playerPos.z },
      } } : record;
      this.bus.emit('combat:outcome', receipt);
      this.bus.emit('combat:outcomeConsequence', {
        entityId: record.entityId,
        outcome: record.outcome,
        reason: record.reason,
        factionId: record.factionId,
        sectorId: record.sectorId,
        t: record.t,
        destruction: record.destruction,
      });
    }
    this._speak(record, outcome === 'killed' ? playerThrowKind(payload, state.playerId) : null);
    this._publishAftermath();
    return record;
  },

  _publishAftermath(reason) {
    const state = this.state;
    if (!state) return null;
    const own = ensureState(state);
    if (isLiveSurvivalRun(state)) {
      own.aftermath = null;
      if (this._choiceSig && this.bus && typeof this.bus.emit === 'function') {
        this.bus.emit('combat:aftermathChoices', { sectorId: state.world && state.world.currentSectorId || null, paused: false, choices: [] });
      }
      this._choiceSig = '';
      return null;
    }
    const sectorId = state.world && state.world.currentSectorId || null;
    const wrecks = sectorWreckMarkers(state, sectorId);
    const wreckIds = wrecks.map(wreckMarkerId);
    const outcomes = [];
    for (const record of own.outcomes) {
      if (!record || record.sectorId !== sectorId) continue;
      const entity = entityFor(state, record.entityId);
      const same = sameOccupant(record, entity);
      const killReceipt = record.outcome === 'killed' || record.dead === true;
      // After the victim leaves the entity store, its hulk must still exist in the wreck owner.
      // The historical outcome can stay while the last legal salvage target disappears.
      const entityId = killReceipt && !same
        ? wreckMarkerId(wrecks.find(marker => marker.victimId === record.entityId))
        : record.entityId;
      outcomes.push({
        outcome: record.outcome,
        entityId,
        sectorId: record.sectorId,
        alive: !!(same && entity.alive !== false),
        dead: record.dead === true,
      });
    }
    const custodyRows = Object.values(state.player?.custodyLedger?.raidAftermath || {})
      .filter((row) => row.sectorId === sectorId && row.status === 'open');
    const custody = custodyRows.map((row) => ({
      key: row.key, fingerprint: row.fingerprint,
      freightRemaining: row.lines.reduce((sum, line) => sum + line.qty - line.returnedQty, 0),
      survivorsPending: Object.values(row.survivors).filter((person) => person.outcome === 'pending').length,
    }));
    // Persistent pods can receive a different numeric id on Continue. The crew's memory id
    // identifies the same survivor; a recycled hull number never does.
    const survivorPods = custodyRows.length ? new Map(indexedTypeScan(state, 'payloads')
      .filter((pod) => pod?.alive !== false && pod?.data?.survivorPodCausal?.memoryId)
      .map((pod) => [pod.data.survivorPodCausal.memoryId, pod])) : new Map();
    for (const row of custodyRows) {
      for (const person of Object.values(row.survivors)) {
        const pod = survivorPods.get(person.survivorId);
        if (person.outcome !== 'pending' || !pod || pod.alive === false
          || pod.data?.survivorPodCausal?.memoryId !== person.survivorId) continue;
        outcomes.unshift({ outcome: 'disabled', entityId: pod.id, sectorId, alive: true, dead: false });
      }
    }
    const baseOffer = aftermathChoices({
      outcomes,
      sectorId,
      wreckIds,
    });
    const freightRemaining = custody.reduce((sum, row) => sum + row.freightRemaining, 0);
    // Name the wreck's top pool commodity in the salvage verb when the marker carries
    // one. Presentation only: ids, targets, viability and effects stay the base offer's.
    const salvageCommodity = topSalvageCommodityName(
      salvageMarkerForTarget(wrecks, baseOffer.targets && baseOffer.targets.salvage),
    );
    const salvageLabel = salvageCommodity ? `Salvage ${salvageCommodity} from the wreck.` : null;
    const choices = baseOffer.choices.map((choice) => {
      let label = choice.label;
      if (choice.id === 'salvage') {
        if (salvageLabel) label = salvageLabel;
        if (custody.length && freightRemaining > 0) label = `${label} (${freightRemaining}u freight unreturned)`;
      } else if (choice.id === 'escape' && custody.length) {
        label = `${choice.label} (custody stays open)`;
      }
      return label === choice.label ? choice : { ...choice, label };
    });
    const offer = custody.length || salvageLabel
      ? { ...baseOffer, ...(custody.length ? { custody } : {}), choices }
      : baseOffer;
    // Before any fight or wreck in this sector there is nothing to choose. Escape-only is
    // published once a fight receipt or a field wreck exists, not on an empty cruise.
    const field = outcomes.length > 0 || offer.choices.some((choice) => choice.id === 'salvage');
    if (!field) {
      own.aftermath = null;
      // A card can stay mounted on a field that drained in-sector: receipts persist, but
      // wreck markers do not. An empty choice list is the resolve signal the deck adapter
      // already honors — it unmounts the card and releases the borrowed answer digits.
      // Resetting the signature also lets an identical re-formed field publish again.
      if (this._choiceSig && this.bus && typeof this.bus.emit === 'function') {
        this.bus.emit('combat:aftermathChoices', { sectorId, paused: false, choices: [] });
      }
      this._choiceSig = '';
      return null;
    }
    // The answered pick follows the wreck. The card stays closed unless the verbs changed
    // or the player entered the sector. A same-verb retarget must not reopen it.
    retargetChosenOffRecycledHull(state, own, offer);
    own.aftermath = offer;
    // The commodity name is descriptive refresh text (like the context line), not a
    // verb change: the marker lands after this system's own kill publish, so counting
    // the name in the signature would re-voice and re-offer the card a moment later.
    // The custody suffix stays in the signature, exactly as before.
    const sig = `${sectorId}|${offer.choices.map((choice) => {
      let sigLabel = choice.label;
      if (choice.id === 'salvage' && salvageLabel && sigLabel.startsWith(salvageLabel)) {
        const base = baseOffer.choices.find((entry) => entry.id === 'salvage');
        if (base) sigLabel = `${base.label}${sigLabel.slice(salvageLabel.length)}`;
      }
      return `${choice.id}:${sigLabel}`;
    }).join(',')}`;
    const verbsChanged = sig !== this._choiceSig;
    // The actual target supplies its label. The nearby observation only admits the card.
    const identities = {};
    const presented = offer.choices.map((choice) => {
      const target = offer.targets[choice.id] ?? null;
      const marker = choice.id === 'salvage' ? wrecks.find(row => wreckMarkerId(row) === target) : null;
      const entity = target == null || marker ? null : entityFor(state, target);
      const record = target == null || marker ? null : own.byEntity[target];
      const matches = record && sameOccupant(record, entity);
      const generation = entity ? occupantGenerationOf(entity) : null;
      const identity = JSON.stringify([sectorId, choice.id, target, generation,
        matches ? record.tick : null, matches ? record.occupantGeneration : null]);
      identities[choice.id] = identity;
      const markerName = marker?.victimLabel !== marker?.victimClass ? marker?.victimLabel : null;
      const entityName = matches && Number.isSafeInteger(generation) && generation > 0 ? record.label : null;
      const name = String(markerName || entityName || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      const noun = choice.id === 'salvage' ? 'Wreck' : choice.id === 'pursuit' ? 'Fled' : choice.id === 'rescue' ? 'Survivor' : null;
      return { id: choice.id, label: choice.label, targetIdentity: identity,
        context: noun && name ? `${noun}: ${name}` : null };
    });
    this._aftermathIdentity = identities;
    const contextSig = JSON.stringify(presented);
    const contextChanged = contextSig !== this._aftermathContextSig;
    this._aftermathContextSig = contextSig;
    if ((verbsChanged || contextChanged || reason === 'sector:enter' || reason === 'stale') && this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('combat:aftermathChoices', {
        sectorId,
        paused: false,
        refreshOnly: !verbsChanged && reason !== 'sector:enter',
        stale: reason === 'stale',
        choices: presented,
        ...(custody.length ? { custody } : {}),
      });
    }
    if (verbsChanged) {
      this._choiceSig = sig;
      if (offer.choices.length >= 2) this._speakChoices(offer);
    }
    return offer;
  },

  _speakChoices(offer) {
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return false;
    const names = offer.choices.map((choice) => choice.label.replace(/\.$/, '')).join(', ');
    return voice.say({
      channel: 'info',
      kind: 'combat',
      id: 'aftermathChoices',
      text: `${names}. The field stays live.`,
      ttl: 3,
    });
  },

  _speakChoice(chosen) {
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function' || !chosen) return false;
    return voice.say({
      channel: 'info',
      kind: 'combat',
      id: 'aftermathChoice',
      text: `${chosen.label} The field stays live.`,
      ttl: 2,
    });
  },

  _speak(record, thrownVerb) {
    // In a Swarm run the wreck, the count and the earned word already say it; the voice lane is for people.
    if (isLiveSurvivalRun(this.state)) return false;
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return false;
    return voice.say({
      channel: 'info',
      kind: 'combat',
      id: `combatOutcome:${record.entityId}`,
      text: outcomeText(record, thrownVerb),
      ttl: 2,
    });
  },

  destroy() {
    if (this.bus && typeof this.bus.off === 'function') {
      if (this._onKilled) this.bus.off('entity:killed', this._onKilled);
      if (this._onFlee) this.bus.off('ai:flee', this._onFlee);
      if (this._onDisabled) this.bus.off('combat:subsystemDisabled', this._onDisabled);
      if (this._onSurrendered) this.bus.off('combat:surrendered', this._onSurrendered);
      if (this._onAftermathChoose) this.bus.off('combat:aftermathChoose', this._onAftermathChoose);
    }
    for (const off of this._unsubs || []) {
      if (typeof off === 'function') off();
    }
    this._unsubs = [];
    this._combatOutcomeQuiet = null;
    this._choiceSig = '';
    this._onKilled = this._onFlee = this._onDisabled = this._onSurrendered = this._onAftermathChoose = null;
  },
};

export function combatOutcomeForEntity(state, entityId) {
  const own = ensureState(state);
  return own.byEntity[entityId] || null;
}

export default combatOutcome;
