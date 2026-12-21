// Nonlethal ship recovery.
//
// Surrender, a player-disabled hostile drive, and a genuinely neutral disabled freighter can each
// open a custody opportunity: the player must massline the hull, reel it close, and physically tow
// it into lawful station protection. Drive disable never writes AI intent or simulates surrender;
// an armed hull remains dangerous and a civilian hull stays ballistic. This system owns only compact
// recovery records and entity-facing custody annotations; credits, reputation, markets, cargo, heat,
// and encounter state remain with their canonical owners through events.
import { protectedStationAt } from '../ai/engagementAuthority.js';
import { ActivityKind, RulesOfEngagement, normalizeActivity } from '../ai/doctrine.js';
import { entityIndexVersion, entityIndexLaneVersion, forEachLivingWorldActor } from '../world/livingWorldViews.js';
import { queryLane, queryTypes } from '../core/entityQuery.js';
import { isHostileToPlayer } from './scanner.js';
import { ensureMoralMemory, pendingMoralDebt, rememberMoralDebt, settleMoralDebt } from './moralMemory.js';
import { promotedPilotIdentity, promotedPilotIdFor } from '../data/pilotCallsigns.js';
import { isSurrenderedContact } from '../combat/contactClassifier.js';
import { yardWritFor, yardAliveFee, YARD_WRIT } from '../careers/origins/hunterOriginData.js';

export { isSurrenderedContact };

export const SURRENDER_SECURE_REEL_WU = 60;
export const SURRENDER_ESCAPE_S = 45;
export const CIVILIAN_RECOVERY_WINDOW_S = 75;

const CUSTODY_DESPAWN_S = 1.5;
const ESCAPE_DESPAWN_S = 12;
const DISABLED_ESCAPE_RETRY_S = 5;
const CIVILIAN_RECOVERY_FALLBACK_SPEED_WU_S = 120;
const RECEIPT_CAP = 32;
// Exact retirement beats a rotating replay window. If a single uninterrupted run ever saturates
// this multi-hour safety budget, new settlements fail closed instead of reopening an old identity.
const RETIRED_RECOVERY_CAP = 1024;
const CIVILIAN_MANIFEST_LINE_CAP = 16;
const CIVILIAN_MANIFEST_QTY_CAP = 512;
// CRT-02 second cast — the prisoner's wingmates. Squad loyalty, not a dice roll: a still-free
// ship of the surrendered hull's own squad flies in, latches, and pulls. Ranges mirror the
// rival-hunter contest's own approach/latch vocabulary.
const SQUAD_RESCUE_WAKE_WU = 1800;
const SQUAD_RESCUE_LATCH_WU = 120;
const SQUAD_RESCUE_FREE_S = 6;
const RECOVERY_SURRENDERED = 'surrendered';
const RECOVERY_DRIVE_DISABLED = 'drive_disabled';
const RECOVERY_CIVILIAN_DISABLED = 'civilian_disabled';
const RECOVERY_ENTITY_INSTANCE = Symbol('surrenderRecoveryEntityInstance');
/** Re-adopt saved surrender/custody annotations; record timers still run every tick. */
export const SURRENDER_READOPT_CADENCE_TICKS = 8;

/** Read-only recovery consent bound to this exact live body, never a recycled annotation ID. */
export function hasRecoveryTowConsent(state, entity) {
  const record = recordForEntity(state?.surrenderRecovery, entity?.id);
  return !!record && state.entities?.get(entity.id) === entity
    && entity[RECOVERY_ENTITY_INSTANCE] === record.id && !record.resolved
    && ['awaiting_tether', 'secured'].includes(record.phase)
    && entity.data?.surrenderRecovery?.id === record.id
    && (record.recoveryKind === RECOVERY_CIVILIAN_DISABLED || isSurrenderedContact(entity));
}

/** Membership lanes for the adoption walk — results read ship/drone members only. */
const READOPT_LANES = ['shipLike'];
const RECOVERY_SQUAD_TYPES = Object.freeze(['ship', 'drone']);
const _recoveryDestinationScratch = [];
const _squadRescuerScratch = [];

export const surrenderRecovery = {
  name: 'surrenderRecovery',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this.registry = ctx.registry || null;
    this._freshRunPending = false;
    ensureState(this.state);
    this._onSurrendered = (payload) => this._register(payload || {}, RECOVERY_SURRENDERED);
    this._onDriveDisabled = (payload) => this._registerDriveDisabled(payload || {});
    this._onDriveEnabled = (payload) => this._driveEnabled(payload || {});
    this._onLatched = (payload) => this._latched(payload || {});
    this._onAttached = (payload) => this._rivalAttached(payload || {});
    this._onLineBroken = (payload) => this._lineBroken(payload || {});
    this._onReel = (payload) => this._reel(payload || {});
    this._onReleased = (payload) => this._release(payload || {});
    this._onBroke = (payload) => this._release({ ...(payload || {}), reason: 'broke' });
    this._onEntityKilled = (payload) => this._rememberCivilianKiller(payload || {});
    this._onManifestRemaining = (payload) => this._manifestRemaining(payload || {});
    this._onSectorExit = () => this._resolveCivilianBoundary('sector_exit');
    this._onPlayerDeath = () => this._resolveCivilianBoundary('player_death');
    this._onSaveRestoring = () => {
      // NPC entities rematerialize after load. Drop only this transient coordinator; a valid saved
      // entity annotation re-adopts below with its durable manifest identity and original deadline.
      if (this.state) this.state.surrenderRecovery = freshState();
      this._freshRunPending = false;
    };
    this._onGameNew = () => this._beginFreshRun();
    this._onGameStarted = () => this._completeFreshRun();
    if (this.bus && typeof this.bus.on === 'function') {
      this.bus.on('combat:surrendered', this._onSurrendered);
      this.bus.on('combat:subsystemDisabled', this._onDriveDisabled);
      this.bus.on('combat:subsystemEnabled', this._onDriveEnabled);
      this.bus.on('tether:latched', this._onLatched);
      this.bus.on('tether:attached', this._onAttached);
      this.bus.on('tether:broken', this._onLineBroken);
      this.bus.on('tether:reel', this._onReel);
      this.bus.on('tether:released', this._onReleased);
      this.bus.on('tether:broke', this._onBroke);
      this.bus.on('entity:killed', this._onEntityKilled);
      this.bus.on('freight:manifestRemaining', this._onManifestRemaining);
      this.bus.on('sector:exit', this._onSectorExit);
      this.bus.on('player:death', this._onPlayerDeath);
      this.bus.on('save:restoring', this._onSaveRestoring);
      // The canonical New Game route emits game:new and later game:started. It does not emit the
      // legacy game:newGame signal, and resetRunState deliberately does not know this additive tree.
      this.bus.on('game:new', this._onGameNew);
      this.bus.on('game:started', this._onGameStarted);
    }
  },

  newGame() {
    if (!this.state) return;
    this._resolveCivilianBoundary('reset');
    this.state.surrenderRecovery = freshState();
  },

  // Explicit player custody retires the recovery offer without paying or changing title.
  relinquishToVesselCustody(entityId) {
    const own=ensureState(this.state);
    const record=recordForEntity(own,entityId);
    const entity=entityFor(this.state,entityId);
    // A record left by a previous occupant of a recycled numeric id is not this hull's
    // to relinquish; the tick loop resolves that original on its own facts.
    if(record&&entity&&entity[RECOVERY_ENTITY_INSTANCE]!==record.id)return true;
    if(record){record.resolved=true;record.phase='transferred';}
    if(entity?.data?.surrenderRecovery)entity.data.surrenderRecovery.phase='transferred';
    return true;
  },

  update(_dt, state) {
    if (state.mode && state.mode !== 'flight') return;
    const own = ensureState(state);
    // Re-adopt an open saved recovery even though this deliberately transient coordinator is not
    // serialized separately. The entity annotation is part of the normal entity save surface.
    // Ships/drones only — living-world views never yield rocks or dressing FX.
    const tick = Number.isInteger(state.tick) ? state.tick : 0;
    if (tick % SURRENDER_READOPT_CADENCE_TICKS === 0) {
      // The adoption walk only discovers something when the indexed actor set changed — a
      // saved annotation or a surrender that arrived before a spawn/load bumped the version.
      // Live surrenders register through the bus handlers instead, so a latched walk is enough.
      const laneVersion = entityIndexLaneVersion(state, READOPT_LANES);
      const version = laneVersion === -1 ? entityIndexVersion(state) : laneVersion;
      if (version == null || own._readoptVersion !== version) {
        own._readoptVersion = version == null ? -1 : version;
        forEachLivingWorldActor(state, (entity) => {
        if (!entity || (entity.type !== 'ship' && entity.type !== 'drone')) return;
        const ai = entity.data && entity.data.ai || {};
        const annotation = entity.data && entity.data.surrenderRecovery;
        if (recordForEntity(own, entity.id) || terminalAnnotation(annotation)) return;
        if (annotation && annotation.recoveryKind === RECOVERY_CIVILIAN_DISABLED
          && driveDisabled(state, entity.id)) {
          this._register({
            entityId: entity.id,
            reason: 'saved_civilian_disabled',
            factionId: entity.factionId,
            type: entity.type,
            savedAnnotation: annotation,
          }, RECOVERY_CIVILIAN_DISABLED, false);
        } else if (annotation && annotation.recoveryKind === RECOVERY_DRIVE_DISABLED
          && driveDisabled(state, entity.id)) {
          this._register({ entityId: entity.id, reason: 'saved_drive_disabled', factionId: entity.factionId, type: entity.type }, RECOVERY_DRIVE_DISABLED, false);
        } else if (ai.fsm === 'surrender') {
          this._register({ entityId: entity.id, reason: 'saved_surrender', factionId: entity.factionId, type: entity.type }, RECOVERY_SURRENDERED);
        } else if (entity.data?.missionTag && yardWritFor(state, entity)?.params?.yardCustody) {
          // Continue can rebuild a mission ship before its old AI or Line exists.
          // Restore the yield through the crew owner. Securing still takes a live reel.
          this.registry?.get('pirateDisengage')?.acceptCrewSurrender(entity.id, 'yard_writ');
        }
        });
      }
    }

    const now = Number(state.simTime) || 0;
    // Scratch refill instead of Object.values: this ran every flight tick. The fill keeps the
    // snapshot semantics — records resolved/deleted mid-loop were still visited by the old
    // snapshot, and records added mid-loop still wait for next tick.
    const records = this._recordsScratch || (this._recordsScratch = []);
    records.length = 0;
    for (const recordKey in own.records) records.push(own.records[recordKey]);
    for (const record of records) {
      if (!record || record.resolved) continue;
      const entity = entityFor(state, record.entityId);
      if (record.hunterWritId && entity?.alive && (entity[RECOVERY_ENTITY_INSTANCE] !== record.id
        || entity.data?.missionTag !== record.hunterWritId)) {
        record.phase = 'lost';
        record.resolved = true;
        continue;
      }
      // Numeric ids recycle: a different live body under this id is not the prisoner.
      // Resolve the original on its own facts without annotating, towing or paying
      // against the foreign hull (the same instance rule as the writ branch above).
      const foreignBody = !!entity && entity.alive !== false
        && entity[RECOVERY_ENTITY_INSTANCE] !== record.id;
      const body = foreignBody ? null : entity;
      if (!body || body.alive === false) {
        if (record.recoveryKind === RECOVERY_CIVILIAN_DISABLED) {
          this._loseCivilianRecovery(record, body, now, 'destroyed', {
            killerId: record.pendingKillerId == null ? null : record.pendingKillerId,
          });
        } else {
          // Executed under an open record: the debt survives them; their crew answers it.
          darkenSlainDebt(state, record, body, now);
          record.resolved = true;
          record.phase = 'lost';
        }
        continue;
      }
      if (record.recoveryKind === RECOVERY_DRIVE_DISABLED && !eligibleDriveRecovery(entity, state)) {
        this._loseDriveRecovery(record, entity, now);
        continue;
      }
      if (record.recoveryKind === RECOVERY_CIVILIAN_DISABLED) {
        if (!driveDisabled(state, entity.id)) {
          this._loseCivilianRecovery(record, entity, now, 'drive_restored');
          continue;
        }
        if (!eligibleCivilianRecovery(entity, state, record.manifest)) {
          this._loseCivilianRecovery(record, entity, now, 'identity_invalid');
          continue;
        }
      }
      if (record.phase === 'secured' || contestLineLive(state, record)) {
        const jurisdiction = protectedStationAt(state, entity);
        if (jurisdiction) this._custody(record, entity, jurisdiction, now);
      }
      if (record.recoveryKind === RECOVERY_SURRENDERED) {
        this._tickSquadRescue(record, entity, now);
      }
      if (!record.resolved && record.recoveryKind === RECOVERY_CIVILIAN_DISABLED
        && Number.isFinite(record.deadlineAt) && now >= record.deadlineAt) {
        this._loseCivilianRecovery(record, entity, now, 'timed_out');
      } else if (!record.resolved && Number.isFinite(record.escapeAt) && now >= record.escapeAt) {
        this._escape(record, entity, now);
      }
    }
  },

  _registerDriveDisabled(payload) {
    if (String(payload.subsystemId || '') !== 'subsystem_drive') return null;
    const entityId = payload.targetId != null ? payload.targetId : payload.entityId;
    const entity = entityFor(this.state, entityId);
    // A manifest civilian is a distinct rescue relation. The disabling blow may come from a raider
    // or another NPC; that must not relax the player-causality gate for ordinary hostile hulls.
    if (eligibleCivilianRecovery(entity, this.state)) {
      return this._register(payload, RECOVERY_CIVILIAN_DISABLED, false);
    }
    if (payload.attackerId !== this.state.playerId) return null;
    return this._register(payload, RECOVERY_DRIVE_DISABLED, true);
  },

  _register(payload, recoveryKind = RECOVERY_SURRENDERED, requireHostile = false) {
    const state = this.state;
    const entityId = payload.targetId != null
      ? payload.targetId
      : payload.entityId != null ? payload.entityId : payload.id;
    const entity = entityFor(state, entityId);
    if (!eligibleRecovery(entity, state, recoveryKind, requireHostile)) return null;
    const own = ensureState(state);
    const manifest = recoveryKind === RECOVERY_CIVILIAN_DISABLED
      ? civilianManifestFor(entity)
      : null;
    const existing = recordForEntity(own, entity.id);
    if (existing) {
      // A drive hit can precede Rook's surrender. Keep the same live Line and
      // custody lock instead of creating a second prize for the same hull.
      if (existing.hunterWritId && !existing.resolved && existing.recoveryKind === RECOVERY_DRIVE_DISABLED
        && recoveryKind === RECOVERY_SURRENDERED && entity[RECOVERY_ENTITY_INSTANCE] === existing.id) {
        existing.recoveryKind = RECOVERY_SURRENDERED;
        if (existing.phase === 'awaiting_tether') existing.escapeAt = state.simTime + SURRENDER_ESCAPE_S;
        annotate(entity, existing, initialInstruction(existing));
        this._notifyHunter(existing, entity);
        return existing;
      }
      const recycledResolvedInstance = (existing.resolved === true || existing.hunterWritId)
        && entity[RECOVERY_ENTITY_INSTANCE] !== existing.id;
      const restartedDriveWindow = (recoveryKind === RECOVERY_DRIVE_DISABLED || existing.hunterWritId)
        && existing.recoveryKind === RECOVERY_DRIVE_DISABLED
        && existing.resolved === true
        && existing.lostReason === 'drive_restored';
      const recycledCivilianIdentity = recoveryKind === RECOVERY_CIVILIAN_DISABLED
        && existing.recoveryKind === RECOVERY_CIVILIAN_DISABLED
        && existing.resolved === true
        && !(entity.data && entity.data.surrenderRecovery && entity.data.surrenderRecovery.id)
        && manifest && existing.manifest
        && manifest.manifestId !== existing.manifest.manifestId;
      if (!recycledResolvedInstance && !restartedDriveWindow && !recycledCivilianIdentity) return existing;
      delete own.records[recordKeyForEntity(entity.id)];
    }
    const now = Number(state.simTime) || 0;
    const saved = payload.savedAnnotation && typeof payload.savedAnnotation === 'object'
      ? payload.savedAnnotation
      : null;
    if (recoveryKind === RECOVERY_CIVILIAN_DISABLED && saved
      && !validSavedCivilianAnnotation(saved, manifest)) {
      rejectSavedCivilianIdentity(entity, saved, 'invalid_saved_annotation');
      return null;
    }
    const currentSectorId = boundedIdentity(state.world && state.world.currentSectorId);
    const savedDestinationStationId = recoveryKind === RECOVERY_CIVILIAN_DISABLED && saved
      && boundedIdentity(saved.sectorId) === currentSectorId
      ? boundedIdentity(saved.destinationStationId)
      : null;
    const destination = recoveryKind === RECOVERY_CIVILIAN_DISABLED
      ? reachableCivilianRecoveryDestination(state, entity, savedDestinationStationId)
      : lawfulRecoveryDestination(state, entity, { currentSectorId });
    // A field-rescue offer is a physical contract, not flavor text. Pirate stations provide no
    // lawful handoff, and a lawful ring that cannot be reached even at the player's unloaded speed
    // ceiling cannot truthfully be offered inside the authored 75-second window.
    if (recoveryKind === RECOVERY_CIVILIAN_DISABLED && !destination) {
      if (saved) rejectSavedCivilianIdentity(entity, saved, 'destination_unavailable');
      return null;
    }
    const startedTick = recoveryKind === RECOVERY_CIVILIAN_DISABLED && Number.isInteger(saved && saved.startedTick)
      ? saved.startedTick
      : (Number.isInteger(state.tick) ? state.tick : Math.max(0, Math.round(now * 60)));
    const id = recoveryKind === RECOVERY_CIVILIAN_DISABLED
      ? civilianRecoveryId(manifest.manifestId, startedTick)
      : `surrender:${entity.id}`;
    if (recoveryKind === RECOVERY_CIVILIAN_DISABLED) {
      const durableOwner = recordForDurableId(own, id);
      if (durableOwner && durableOwner.entityId !== entity.id) {
        rejectDuplicateCivilianIdentity(entity, id);
        return null;
      }
    }
    const savedDeadline = Number(saved && saved.deadlineAt);
    const deadlineAt = recoveryKind === RECOVERY_CIVILIAN_DISABLED
      ? (saved && Number.isFinite(savedDeadline) && savedDeadline >= 0
          ? savedDeadline
          : now + CIVILIAN_RECOVERY_WINDOW_S)
      : null;
    const restoredPhase = recoveryKind === RECOVERY_CIVILIAN_DISABLED
      ? restoredCivilianPhase(state, entity.id)
      : 'awaiting_tether';
    const worldOwnsPersistence = recoveryKind === RECOVERY_CIVILIAN_DISABLED
      && durableWorldEntity(state, entity);
    const record = {
      id,
      entityId: entity.id,
      squadId: payload.squadId || null,
      factionId: entity.factionId || payload.factionId || null,
      sectorId: state.world && state.world.currentSectorId || null,
      destinationStationId: destination && destination.stationId || null,
      reason: payload.reason || recoveryKind,
      recoveryKind,
      phase: restoredPhase,
      startedAt: now,
      startedTick,
      escapeAt: recoveryKind === RECOVERY_SURRENDERED ? now + SURRENDER_ESCAPE_S : null,
      deadlineAt,
      securedAt: restoredPhase === 'secured'
        ? (saved && Number.isFinite(Number(saved.securedAt)) ? Number(saved.securedAt) : now)
        : null,
      resolvedAt: null,
      resolved: false,
      rewardCr: recoveryKind === RECOVERY_CIVILIAN_DISABLED
        ? civilianRecoveryReward(manifest)
        : custodyReward(entity),
      manifest,
      ownedPersistent: recoveryKind === RECOVERY_CIVILIAN_DISABLED
        ? (worldOwnsPersistence
            ? false
            : (saved ? saved.ownedPersistent === true : !(entity.flags && entity.flags.persistent === true)))
        : false,
    };
    const writ = yardWritFor(state, entity);
    if (writ && recoveryKind !== RECOVERY_CIVILIAN_DISABLED) {
      record.hunterWritId = writ.id;
      record.rewardCr = yardAliveFee(writ.params.yardDeadFee ?? writ.reward_cr);
      record.destinationStationId = YARD_WRIT.stationId;
    }
    if (recoveryKind === RECOVERY_CIVILIAN_DISABLED && !worldOwnsPersistence) {
      entity.flags = entity.flags || {};
      entity.flags.persistent = true;
    }
    Object.defineProperty(entity, RECOVERY_ENTITY_INSTANCE, {
      value: id,
      configurable: true,
    });
    own.records[recordKeyForEntity(entity.id)] = record;
    annotate(entity, record, initialInstruction(record));
    this._notifyHunter(record, entity);
    this._say(record, entity);
    this._emit('surrender:option', publicRecord(record, entity));
    return record;
  },

  _latched(payload) {
    const state = this.state;
    const targetId = payload.targetId;
    const record = recordForEntity(ensureState(state), targetId);
    if (!record || record.resolved || record.phase !== 'awaiting_tether') return false;
    const playerId = payload.actorId != null ? payload.actorId : state.playerId;
    if (playerId !== state.playerId) return false;
    const attachment = canonicalPlayerAttachment(state, targetId, payload.attachmentId);
    if (!attachment) return false;
    const entity = entityFor(state, targetId);
    if (!entity || !eligibleActiveRecovery(entity, state, record)) return false;
    if (Number.isFinite(Number(attachment.restLength))
      && Number(attachment.restLength) <= SURRENDER_SECURE_REEL_WU) {
      return this._secure(record, entity);
    }
    record.phase = 'tethered';
    if (entity) annotate(entity, record, 'Hold massline reel until the custody lock engages.');
    this._emit('surrender:tethered', publicRecord(record, entity));
    return true;
  },

  _reel(payload) {
    const state = this.state;
    if (payload.actorId !== state.playerId || payload.targetId == null) return false;
    const record = recordForEntity(ensureState(state), payload.targetId);
    if (!record || record.resolved || !['awaiting_tether', 'tethered'].includes(record.phase)) return false;
    const attachment = canonicalPlayerAttachment(state, payload.targetId, payload.attachmentId);
    if (!attachment || !Number.isFinite(Number(attachment.restLength))
      || Number(attachment.restLength) > SURRENDER_SECURE_REEL_WU) return false;
    const entity = entityFor(state, payload.targetId);
    if (!entity || !eligibleActiveRecovery(entity, state, record)) return false;
    return this._secure(record, entity);
  },

  _secure(record, entity) {
    if (!record || record.resolved || record.phase === 'secured') return false;
    record.phase = 'secured';
    record.securedAt = Number(this.state.simTime) || 0;
    record.escapeAt = null;
    annotate(entity, record, initialInstruction(record));
    this._notifyHunter(record, entity);
    this._emit('surrender:secured', publicRecord(record, entity));
    return true;
  },

  // The kernel owns contest joints and their cuts/snaps. This owner only tracks
  // the holders and settles custody once one pilot delivers the prize alone.
  _rivalAttached(payload) {
    const state = this.state;
    const targetId = payload.targetId;
    if (targetId == null) return false;
    const record = recordForEntity(ensureState(state), targetId);
    if (!record || record.resolved || record.phase !== 'secured'
      || !canonicalPlayerAttachment(state, targetId)) return false;
    const actorId = payload.actorId != null ? payload.actorId : payload.ownerId;
    if (actorId == null || actorId === state.playerId) return false;
    if (!rivalAttachmentLive(state, payload.attachmentId, actorId, targetId)) return false;
    if (record.contest && record.contest.attachmentId === String(payload.attachmentId)
      && contestLineLive(state, record)) return false;
    const entity = entityFor(state, targetId);
    if (!entity || entity.alive === false) return false;
    record.contest = {
      attachmentId: String(payload.attachmentId),
      rivalId: actorId,
      contestedAt: Number(state.simTime) || 0,
    };
    const rivalName = displayNameFor(state, entityFor(state, actorId));
    annotate(entity, record, `Tow contested — ${rivalName} holds the far end. Break their line to take the prize.`);
    this._emit('surrender:contested', {
      ...publicRecord(record, entity),
      rivalId: actorId,
      rivalName,
      text: `TOW CONTESTED - ${rivalName} latched the far end of the prize.`,
    });
    this._emit('toast', { kind: 'warn', ttl: 5,
      text: `TOW CONTESTED - ${rivalName} latched the far end of the prize. Break their line or release yours.` });
    return true;
  },

  _lineBroken(payload) {
    const attachmentId = payload.attachmentId != null ? String(payload.attachmentId) : null;
    if (attachmentId == null) return false;
    const state = this.state;
    const own = ensureState(state);
    if (payload.ownerId === state.playerId && !canonicalPlayerAttachment(state, payload.targetId)) {
      this._release({ targetId: payload.targetId, reason: 'broke' });
    }
    for (const record of Object.values(own.records)) {
      if (!record || record.resolved || !record.contest) continue;
      if (String(record.contest.attachmentId) !== attachmentId) continue;
      const entity = entityFor(state, record.entityId);
      clearContest(record);
      if (record.phase === 'awaiting_tether' && record.recoveryKind === RECOVERY_SURRENDERED) {
        record.escapeAt = (Number(state.simTime) || 0) + SURRENDER_ESCAPE_S;
      }
      if (entity && entity.alive !== false) {
        annotate(entity, record, contestClearedInstruction(record));
      }
      this._emit('surrender:contestResolved', {
        ...publicRecord(record, entity),
        reason: payload.reason || 'broken',
      });
      return true;
    }
    return false;
  },

  _release(payload) {
    const entityId = payload.targetId;
    const record = recordForEntity(ensureState(this.state), entityId);
    if (!record || record.resolved || !['tethered', 'secured'].includes(record.phase)) return false;
    const entity = entityFor(this.state, entityId);
    if (!entity || entity.alive === false) return false;
    if (record.recoveryKind === RECOVERY_CIVILIAN_DISABLED) {
      return this._loseCivilianRecovery(
        record,
        entity,
        Number(this.state.simTime) || 0,
        payload.reason === 'broke' ? 'tether_broke' : 'released',
      );
    }
    record.phase = 'awaiting_tether';
    record.securedAt = null;
    const rivalHolding = contestLineLive(this.state, record);
    if (!rivalHolding) clearContest(record);
    record.escapeAt = !rivalHolding && record.recoveryKind === RECOVERY_SURRENDERED
      ? (Number(this.state.simTime) || 0) + SURRENDER_ESCAPE_S
      : null;
    annotate(entity, record, rivalHolding
      ? 'Prize released. The rival holds the tow; relatch to contest it.'
      : record.recoveryKind === RECOVERY_SURRENDERED
      ? 'Custody lock lost. Relatch before this ship escapes.'
      : 'Custody lock lost. Relatch while the drive remains disabled.');
    this._emit('surrender:recoveryLost', publicRecord(record, entity));
    this._notifyHunter(record, entity);
    return true;
  },

  _notifyHunter(record, entity, holderId = null) {
    if (record.hunterWritId) this.registry?.get('missions')?.onHunterRecovery?.(entity, record, holderId);
  },

  _custody(record, entity, jurisdiction, now) {
    if (record.resolved) return false;
    const playerHolding = canonicalPlayerAttachment(this.state, entity.id);
    const rivalHolding = contestLineLive(this.state, record);
    if (record.hunterWritId && (jurisdiction.stationId !== record.destinationStationId
      || (!playerHolding && !rivalHolding) || yardWritFor(this.state, entity)?.id !== record.hunterWritId)) return false;
    if (rivalHolding && playerHolding) return false;
    if (rivalHolding) {
      const rival = entityFor(this.state, record.contest.rivalId);
      if (protectedStationAt(this.state, rival)?.stationId !== jurisdiction.stationId) return false;
    } else if (record.phase !== 'secured') return false;
    const holderId = rivalHolding ? record.contest.rivalId : this.state.playerId;
    if (record.contest) clearContest(record);
    if (record.recoveryKind === RECOVERY_CIVILIAN_DISABLED) {
      return this._recoverCivilian(record, entity, jurisdiction, now);
    }
    record.resolved = true;
    record.phase = 'custody';
    record.resolvedAt = now;
    record.stationId = jurisdiction.stationId;
    record.authorityFactionId = jurisdiction.factionId || null;
    const data = entity.data || (entity.data = {});
    data.despawnAt = now + CUSTODY_DESPAWN_S;
    annotate(entity, record, 'Custody transferred.');
    // A pilot in chains has no comeback: the spared debt closes here, or the h7
    // moral-return encounter would resurrect a prisoner as a free vengeful raider.
    const settledDebt = settleSparedDebt(this.state, entity, 'custody');
    if (settledDebt) record.settledDebtId = settledDebt.id;
    const receipt = {
      id: `surrender-custody:${entity.id}`,
      shape: 'surrender_custody',
      outcome: 'custody',
      entityId: entity.id,
      factionId: record.factionId,
      authorityFactionId: record.authorityFactionId,
      stationId: record.stationId,
      credits: rivalHolding ? 0 : record.rewardCr,
      ...(rivalHolding ? { holderId } : {}),
      t: now,
      recoveryKind: record.recoveryKind,
      settledDebtId: (settledDebt && settledDebt.id) || null,
      text: (rivalHolding
        ? 'CUSTODY TRANSFERRED - the rival delivered the prize; no bounty paid to you.'
        : record.recoveryKind === RECOVERY_DRIVE_DISABLED
        ? 'CUSTODY TRANSFERRED - disabled hull secured without a kill.'
        : 'CUSTODY TRANSFERRED - surrendered hull secured without a kill.')
        + (settledDebt ? ` ${settledDebt.name} is in chains; the ledger closes.` : ''),
    };
    const own = ensureState(this.state);
    own.receipts.push(receipt);
    if (own.receipts.length > RECEIPT_CAP) own.receipts.splice(0, own.receipts.length - RECEIPT_CAP);
    // An authored writ has one fee and one faction receipt. Mission completion
    // pays the live price instead of stacking a generic capture bounty on top.
    if (!rivalHolding && !record.hunterWritId) this._emit('economy:grantCredits', {
      amount: record.rewardCr,
      reason: `surrender_custody:${entity.id}`,
      entityId: entity.id,
    });
    if (!rivalHolding && !record.hunterWritId && record.authorityFactionId) {
      this._emit('faction:repDelta', {
        factionId: record.authorityFactionId,
        delta: 2,
        reason: 'surrender_custody',
        entityId: entity.id,
      });
    }
    if (rivalHolding) {
      this._emit('surrender:contestResolved', { ...receipt, holderId, reason: 'rival_custody' });
      this._notifyHunter(record, entity, holderId);
      this._emit('toast', { text: receipt.text, kind: 'info', ttl: 4 });
      return true;
    }
    this._emit('law:custodyTransfer', { ...receipt });
    this._emit('combat:nonlethalResolution', { ...receipt });
    this._emit('encounter:receipt', { ...receipt });
    this._notifyHunter(record, entity, holderId);
    return true;
  },

  _recoverCivilian(record, entity, jurisdiction, now) {
    if (record.resolved || !eligibleCivilianRecovery(entity, this.state, record.manifest)) return false;
    const manifest = civilianManifestFor(entity);
    if (!sameManifestIdentity(manifest, record.manifest)) return false;
    const settled = {
      ...record,
      resolved: true,
      phase: 'recovered',
      resolvedAt: now,
      stationId: jurisdiction.stationId,
      authorityFactionId: jurisdiction.factionId || null,
      manifest,
      rewardCr: civilianRecoveryReward(manifest),
    };
    const receipt = civilianReceipt(settled, entity, now, 'recovered', {
      stationId: settled.stationId,
      authorityFactionId: settled.authorityFactionId,
    });
    // Receipt admission is the idempotency commit point. A restored/corrupt duplicate must not
    // despawn or protect a second hull, apply market supply, grant credits/rep, or publish settlement.
    if (!this._storeReceipt(receipt)) {
      record.resolved = true;
      record.phase = 'lost';
      record.resolvedAt = now;
      record.lostReason = 'duplicate_receipt';
      annotate(entity, record, 'Duplicate freight identity rejected; no settlement applied.');
      releaseOwnedPersistence(entity, record);
      this._emit('surrender:recoveryLost', publicRecord(record, entity));
      return false;
    }
    Object.assign(record, settled);
    const data = entity.data || (entity.data = {});
    data.despawnAt = now + CUSTODY_DESPAWN_S;
    data.nonlethalCustody = 'civilian_freight_recovery';
    // The transfer is already complete. Use combat's existing invulnerability flag only for the
    // short readable despawn beat so a late projectile cannot turn a successful rescue into a kill.
    entity.flags = entity.flags || {};
    entity.flags.invuln = true;
    annotate(entity, record, 'Freighter and manifest transferred to lawful recovery control.');
    releaseOwnedPersistence(entity, record);

    for (const line of manifest.lines) {
      this._emit('economy:applyTradePressure', {
        stationId: record.stationId,
        good: line.commodityId,
        commodityId: line.commodityId,
        vol: line.qty,
        source: 'civilian_freight_recovery',
        cause: 'civilian_freight_recovery',
        manifestId: manifest.manifestId,
        receiptId: receipt.id,
      });
    }
    if (record.rewardCr > 0) {
      this._emit('economy:grantCredits', {
        amount: record.rewardCr,
        reason: `civilian_freight_recovery:${manifest.manifestId}`,
        entityId: entity.id,
        manifestId: manifest.manifestId,
        receiptId: receipt.id,
      });
    }
    if (record.authorityFactionId) {
      this._emit('faction:repDelta', {
        factionId: record.authorityFactionId,
        delta: 2,
        reason: 'civilian_freight_recovery',
        entityId: entity.id,
        manifestId: manifest.manifestId,
        receiptId: receipt.id,
      });
    }
    this._emit('freight:recovery', { ...receipt });
    this._emit('encounter:receipt', { ...receipt });
    return true;
  },

  _escape(record, entity, now) {
    if (record.resolved || record.recoveryKind !== RECOVERY_SURRENDERED) return false;
    // Surrender is a crew decision, not engine repair. A powerless prisoner can still drift
    // and be towed, but cannot burn away or earn a despawn merely because a timer elapsed.
    // Recheck quietly at a bounded cadence so an actual later drive repair can reopen escape.
    if (driveDisabled(this.state, entity.id)) {
      record.escapeAt = now + DISABLED_ESCAPE_RETRY_S;
      annotate(entity, record, 'Drive remains disabled. This surrendered hull still needs a tow.');
      return false;
    }
    record.resolved = true;
    record.phase = 'escaped';
    record.resolvedAt = now;
    const data = entity.data || (entity.data = {});
    const ai = data.ai || (data.ai = {});
    const intent = data.intent || (data.intent = {});
    const player = entityFor(this.state, this.state.playerId);
    const away = awayFrom(entity, player);
    ai.fsm = 'flee';
    ai.passive = true;
    ai.forcePlayerTarget = false;
    ai.huntPlayer = false;
    ai.forceFlee = true;
    ai.motiveSatisfied = true;
    ai.pirateDisengaged = true;
    ai.roe = RulesOfEngagement.HOLD_FIRE;
    ai.activity = normalizeActivity({
      kind: ActivityKind.FLEE,
      reason: 'surrender_recovery:window_expired',
      anchor: entity.pos,
      leashRadius: 1800,
      startedTick: this.state.tick | 0,
      targetId: null,
    });
    intent.fire = false;
    intent.fireGroup = null;
    intent.moveX = away.x;
    intent.moveZ = away.z;
    intent.boost = true;
    data.despawnAt = now + ESCAPE_DESPAWN_S;
    annotate(entity, record, 'Surrender window expired; contact escaped.');
    const debt = ensureEscapeDebt(this.state, entity, now);
    if (debt) {
      record.escapeeDebtId = debt.id;
      this._threatenEscapee(record, entity, debt);
    }
    this._emit('surrender:escaped', { ...publicRecord(record, entity), escapeeDebtId: (debt && debt.id) || null });
    this._notifyHunter(record, entity);
    return true;
  },

  /**
   * CRT-02 second cast — the prisoner's wingmates. While the player holds a surrendered
   * hull on the line, a surviving squadmate peels off, latches the far end, and hauls it
   * away. The same attachment kernel, the same contest record, the same physics verdicts:
   * cut their line and the rescue fails; lose yours and after a few seconds of their pull
   * the prisoner slips your custody and runs free with the squad.
   */
  _tickSquadRescue(record, prisoner, now) {
    if (record.resolved || !prisoner || prisoner.alive === false || !prisoner.pos) return;
    const state = this.state;
    const lines = this.registry?.get('combat')?.kernel?.attachments;
    const playerHolding = record.phase === 'secured' && !!canonicalPlayerAttachment(state, prisoner.id);
    const rescue = record.squadRescue;

    if (rescue) {
      const rescuer = entityFor(state, rescue.rescuerId);
      const rai = rescuer && rescuer.data && rescuer.data.ai || {};
      const line = rescue.attachmentId != null && lines ? lines.get(rescue.attachmentId) : null;
      const lineLive = line && line.state === 'active';
      const rescuerOk = rescuer && rescuer.alive !== false && rescuer.pos
        && rai.fsm !== 'surrender' && rai.fsm !== 'flee';
      if (!rescuerOk || (rescue.phase === 'tow' && !lineLive) || (playerHolding === false && !lineLive && rescue.phase === 'tow')) {
        // Rescue broken — hand the helm back and never re-roll for this prize.
        if (rescuer && rescuer.data) {
          const intent = rescuer.data.intent || (rescuer.data.intent = {});
          intent.moveX = 0; intent.moveZ = 0; intent.boost = false; intent.fire = false; intent.fireGroup = null;
          rai.passive = rescue.wasPassive === true;
        }
        record.squadRescue = null;
        record.squadRescueDone = true;
        return;
      }
      const intent = rescuer.data.intent || (rescuer.data.intent = {});
      rai.passive = true; // its helm, not the tactical planner's — one pilot at a time
      if (rescue.phase === 'approach') {
        const dx = prisoner.pos.x - rescuer.pos.x;
        const dz = prisoner.pos.z - rescuer.pos.z;
        const d2 = dx * dx + dz * dz;
        const len = Math.hypot(dx, dz) || 1;
        intent.moveX = dx / len; intent.moveZ = dz / len; intent.boost = true;
        intent.fire = false; intent.fireGroup = null;
        if (d2 <= SQUAD_RESCUE_LATCH_WU * SQUAD_RESCUE_LATCH_WU
            && lines && typeof lines.create === 'function') {
          const created = lines.create({
            defId: 'tether_standard', ownerId: rescuer.id, targetId: prisoner.id,
            controlMode: 'squad_rescue',
            sourceWorld: { x: rescuer.pos.x, y: 0, z: rescuer.pos.z },
            targetWorld: { x: prisoner.pos.x, y: 0, z: prisoner.pos.z },
          });
          if (created && created.ok) {
            rescue.attachmentId = created.attachment.id;
            rescue.phase = 'tow';
            // tether:attached already staged the generic contest; mark whose line this is
            // so custody math can tell a squad rescue from a bounty delivery.
            if (record.contest && record.contest.rivalId === rescuer.id) record.contest.kind = 'squad_rescue';
          }
        }
      } else {
        // Tow phase: haul the prize away from the player.
        const player = entityFor(state, state.playerId);
        const away = awayFrom(rescuer, player || prisoner);
        intent.moveX = away.x; intent.moveZ = away.z; intent.boost = true;
        intent.fire = false; intent.fireGroup = null;
        if (!playerHolding) {
          // Your line is off and theirs is on — a few seconds of their pull and it is gone.
          if (!Number.isFinite(rescue.freeAt)) rescue.freeAt = now + SQUAD_RESCUE_FREE_S;
          if (now >= rescue.freeAt) {
            const rescueLine = rescue.attachmentId;
            const rescuerName = displayNameFor(state, rescuer);
            this._escape(record, prisoner, now);
            annotate(prisoner, record, `Hauled out of your line by ${rescuerName} — it runs with the squad.`);
            // They pulled their friend out; they run together.
            if (rescuer.data && rescuer.data.ai) {
              rescuer.data.ai.forceFlee = true;
              rescuer.data.ai.passive = rescue.wasPassive === true;
            }
            if (lineLive && lines && typeof lines.cut === 'function') lines.cut(rescueLine, rescuer.id, 'rescue_complete');
            this._emit('toast', { kind: 'warn', ttl: 5,
              text: `SQUAD RESCUE - ${rescuerName} hauled their wingmate out of your line.` });
            record.squadRescue = null;
            record.squadRescueDone = true;
          }
        } else {
          rescue.freeAt = null;
        }
      }
      return;
    }

    // No live rescue: pick the squadmate who comes — deterministic lowest id among the
    // still-fighting ships of the prisoner's own squad.
    if (!playerHolding || record.squadRescueDone || !record.squadId || !lines) return;
    if (state.ui && state.ui.docked || (state.player && state.player.flags && state.player.flags.docked)) return;
    if (protectedStationAt(state, prisoner)) return; // lawful rings keep the contest off
    const rescuer = pickSquadRescuer(state, prisoner, record.squadId, lines);
    if (!rescuer) return;
    record.squadRescue = {
      rescuerId: rescuer.id,
      phase: 'approach',
      wasPassive: rescuer.data && rescuer.data.ai && rescuer.data.ai.passive === true,
      attachmentId: null,
      freeAt: null,
    };
    const rai = rescuer.data.ai || (rescuer.data.ai = {});
    rai.passive = true;
    const intent = rescuer.data.intent || (rescuer.data.intent = {});
    intent.moveX = 0; intent.moveZ = 0; intent.boost = false; intent.fire = false; intent.fireGroup = null;
    this._emit('toast', { kind: 'warn', ttl: 5,
      text: `Its wingmates are coming for the tow — keep clear of their line.` });
  },

  _threatenEscapee(record, entity, debt) {
    const text = `${debt.name}: You should have held the rope. I'll be seeing you.`;
    const voice = this.helpers && this.helpers.voice;
    if (voice && typeof voice.say === 'function') {
      return voice.say({
        channel: 'bark',
        kind: 'surrenderEscape',
        id: `surrenderRecovery:${record.entityId}:escape-threat`,
        text,
        ttl: 3,
        factionId: entity.factionId || record.factionId || null,
      });
    }
    this._emit('toast', { text, kind: 'surrenderEscape', ttl: 3 });
    return true;
  },

  _loseDriveRecovery(record, entity, now) {
    if (record.resolved) return false;
    record.resolved = true;
    record.phase = 'lost';
    record.resolvedAt = now;
    record.lostReason = 'drive_restored';
    annotate(entity, record, 'Drive restored; nonlethal custody window closed.');
    this._notifyHunter(record, entity);
    this._emit('surrender:recoveryLost', publicRecord(record, entity));
    return true;
  },

  _driveEnabled(payload) {
    if (String(payload.subsystemId || '') !== 'subsystem_drive') return false;
    const entityId = payload.targetId != null ? payload.targetId : payload.entityId;
    const record = recordForEntity(ensureState(this.state), entityId);
    if (!record || record.resolved || record.recoveryKind !== RECOVERY_CIVILIAN_DISABLED) return false;
    return this._loseCivilianRecovery(
      record,
      entityFor(this.state, entityId),
      Number(this.state.simTime) || 0,
      'drive_restored',
    );
  },

  _rememberCivilianKiller(payload) {
    const entityId = payload.id != null ? payload.id : payload.targetId;
    const record = recordForEntity(ensureState(this.state), entityId);
    if (!record || record.resolved || record.recoveryKind !== RECOVERY_CIVILIAN_DISABLED) return false;
    record.pendingKillerId = payload.killerId == null ? null : payload.killerId;
    return true;
  },

  _manifestRemaining(payload) {
    const carrierId = payload.carrierId;
    const record = recordForEntity(ensureState(this.state), carrierId);
    if (!record || record.resolved || record.recoveryKind !== RECOVERY_CIVILIAN_DISABLED) return false;
    const entity = entityFor(this.state, carrierId);
    if (!entity || entity.alive === false) return false;
    const data = entity.data || {};
    const custody = data.freightCustody;
    const persistence = data.freightCustodyPersistence;
    if (!custody || custody.status !== 'carrier'
      || custody.carrierId !== entity.id
      || custody.carrierIdentityKey !== data.predationIdentityKey
      || custody.carrierIdentityKey !== data.freightCustodyCarrierIdentityKey
      || custody.carrierIdentityKey !== payload.carrierIdentityKey
      || custody.encounterId !== payload.encounterId
      || custody.manifestId !== payload.manifestId
      || !persistence || persistence.role !== 'carrier'
      || persistence.custodyId !== payload.custodyId
      || record.manifest.manifestId !== payload.manifestId
      || record.manifest.freighterKey !== payload.freighterKey) return false;
    const remainingQty = Number(payload.remainingQty);
    const liveManifest = civilianManifestFor(entity);
    const publishedManifest = civilianManifestFor({ data: { cargoManifest: payload.manifest } });
    if (!Number.isInteger(remainingQty) || remainingQty < 0
      || Number(payload.manifest && payload.manifest.totalQty) !== remainingQty
      || !liveManifest || !publishedManifest
      || liveManifest.totalQty !== remainingQty
      || !sameManifestContents(liveManifest, publishedManifest)
      || !sameManifestIdentity(liveManifest, record.manifest)) return false;
    if (sameManifestContents(record.manifest, liveManifest)) return false;
    record.manifest = cloneManifest(liveManifest);
    record.rewardCr = civilianRecoveryReward(liveManifest);
    const instruction = data.surrenderRecovery && data.surrenderRecovery.instruction
      || initialInstruction(record);
    annotate(entity, record, instruction);
    this._emit('surrender:updated', publicRecord(record, entity));
    return true;
  },

  _loseCivilianRecovery(record, entity, now, outcome, extra = {}) {
    if (!record || record.resolved || record.recoveryKind !== RECOVERY_CIVILIAN_DISABLED) return false;
    const liveManifest = civilianManifestFor(entity);
    const manifest = sameManifestIdentity(liveManifest, record.manifest) ? liveManifest : record.manifest;
    record.resolved = true;
    record.phase = 'lost';
    record.resolvedAt = now;
    record.lostReason = String(outcome || 'abandoned');
    if (manifest) record.manifest = manifest;
    if (entity) annotate(entity, record, civilianLossInstruction(record.lostReason));
    const receipt = civilianReceipt(record, entity, now, record.lostReason, extra);
    releaseOwnedPersistence(entity, record);
    if (!this._storeReceipt(receipt)) return false;
    this._emit('surrender:recoveryLost', publicRecord(record, entity));
    this._emit('freight:recoveryAbandoned', { ...receipt });
    this._emit('encounter:receipt', { ...receipt });
    return true;
  },

  _resolveCivilianBoundary(outcome) {
    if (!this.state) return 0;
    const own = ensureState(this.state);
    const now = Number(this.state.simTime) || 0;
    let resolved = 0;
    for (const record of Object.values(own.records)) {
      if (!record || record.resolved || record.recoveryKind !== RECOVERY_CIVILIAN_DISABLED) continue;
      // A recycled numeric id must not annotate or strip persistence from a foreign hull.
      const entity = entityFor(this.state, record.entityId);
      const body = entity && entity[RECOVERY_ENTITY_INSTANCE] === record.id ? entity : null;
      if (this._loseCivilianRecovery(record, body, now, outcome)) resolved++;
    }
    return resolved;
  },

  _beginFreshRun() {
    if (!this.state) return;
    this._resolveCivilianBoundary('new_game');
    this.state.surrenderRecovery = freshState();
    this._freshRunPending = true;
  },

  _completeFreshRun() {
    if (!this.state) return;
    if (!this._freshRunPending) this._resolveCivilianBoundary('game_started');
    // resetRunState does not include additive subsystem trees. Reassert the empty run boundary after
    // the canonical game:new -> game:started transition so recycled entity ids cannot inherit state.
    this.state.surrenderRecovery = freshState();
    this._freshRunPending = false;
  },

  _storeReceipt(receipt) {
    if (!receipt || !receipt.id) return false;
    const own = ensureState(this.state);
    const recoveryId = receipt.recoveryId || legacyCivilianRecoveryId(receipt);
    if (recoveryId && own.retiredRecoveryIds.includes(recoveryId)) return false;
    if (own.receipts.some((item) => item && (
      item.id === receipt.id
      || (recoveryId && (
        item.recoveryId === recoveryId
        || (typeof item.id === 'string' && item.id.startsWith(`${recoveryId}:`))
      ))
    ))) return false;
    if (recoveryId) {
      if (own.retiredRecoveryIds.length >= RETIRED_RECOVERY_CAP) return false;
      own.retiredRecoveryIds.push(recoveryId);
    }
    own.receipts.push(receipt);
    if (own.receipts.length > RECEIPT_CAP) own.receipts.splice(0, own.receipts.length - RECEIPT_CAP);
    return true;
  },

  _say(record, entity) {
    if (record.spoken) return false;
    record.spoken = true;
    const text = record.hunterWritId ? initialInstruction(record) : record.recoveryKind === RECOVERY_CIVILIAN_DISABLED
      ? 'MASSLINE: Civilian drive disabled. Reel inside 60 and tow the manifest to lawful cover.'
      : record.recoveryKind === RECOVERY_DRIVE_DISABLED
        ? 'MASSLINE: Drive disabled. Reel the hull inside 60, then tow to station custody.'
        : 'MASSLINE: Reel the yielded ship inside 60, then tow to station custody.';
    const voice = this.helpers && this.helpers.voice;
    if (voice && typeof voice.say === 'function') {
      return voice.say({
        channel: 'info',
        kind: 'surrenderRecovery',
        id: `surrenderRecovery:${record.entityId}`,
        text,
        ttl: 4,
      });
    }
    this._emit('toast', { text, kind: 'info', ttl: 4 });
    return true;
  },

  _emit(event, payload) {
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit(event, payload);
  },

  destroy() {
    if (this.bus && typeof this.bus.off === 'function') {
      if (this._onSurrendered) this.bus.off('combat:surrendered', this._onSurrendered);
      if (this._onDriveDisabled) this.bus.off('combat:subsystemDisabled', this._onDriveDisabled);
      if (this._onDriveEnabled) this.bus.off('combat:subsystemEnabled', this._onDriveEnabled);
      if (this._onLatched) this.bus.off('tether:latched', this._onLatched);
      if (this._onAttached) this.bus.off('tether:attached', this._onAttached);
      if (this._onLineBroken) this.bus.off('tether:broken', this._onLineBroken);
      if (this._onReel) this.bus.off('tether:reel', this._onReel);
      if (this._onReleased) this.bus.off('tether:released', this._onReleased);
      if (this._onBroke) this.bus.off('tether:broke', this._onBroke);
      if (this._onEntityKilled) this.bus.off('entity:killed', this._onEntityKilled);
      if (this._onManifestRemaining) this.bus.off('freight:manifestRemaining', this._onManifestRemaining);
      if (this._onSectorExit) this.bus.off('sector:exit', this._onSectorExit);
      if (this._onPlayerDeath) this.bus.off('player:death', this._onPlayerDeath);
      if (this._onSaveRestoring) this.bus.off('save:restoring', this._onSaveRestoring);
      if (this._onGameNew) this.bus.off('game:new', this._onGameNew);
      if (this._onGameStarted) this.bus.off('game:started', this._onGameStarted);
    }
    this._onSurrendered = this._onDriveDisabled = this._onDriveEnabled = null;
    this._onLatched = this._onAttached = this._onLineBroken = null;
    this._onReel = this._onReleased = this._onBroke = null;
    this._onEntityKilled = this._onManifestRemaining = this._onSectorExit = this._onPlayerDeath = null;
    this._onSaveRestoring = null;
    this._onGameNew = this._onGameStarted = null;
  },
};

function freshState() {
  return { records: {}, receipts: [], retiredRecoveryIds: [] };
}

function ensureState(state) {
  if (!state.surrenderRecovery || typeof state.surrenderRecovery !== 'object') state.surrenderRecovery = freshState();
  if (!state.surrenderRecovery.records || typeof state.surrenderRecovery.records !== 'object') state.surrenderRecovery.records = {};
  // for..in, not Object.values: ensureState runs inside update(), so the values snapshot was
  // a per-tick allocation on the sim thread.
  for (const recordKey in state.surrenderRecovery.records) {
    const record = state.surrenderRecovery.records[recordKey];
    if (record && !record.recoveryKind) record.recoveryKind = RECOVERY_SURRENDERED;
  }
  if (!Array.isArray(state.surrenderRecovery.receipts)) state.surrenderRecovery.receipts = [];
  if (!Array.isArray(state.surrenderRecovery.retiredRecoveryIds)) {
    state.surrenderRecovery.retiredRecoveryIds = [];
  }
  for (const receipt of state.surrenderRecovery.receipts) {
    const recoveryId = receipt && (receipt.recoveryId || legacyCivilianRecoveryId(receipt));
    if (recoveryId && !state.surrenderRecovery.retiredRecoveryIds.includes(recoveryId)
      && state.surrenderRecovery.retiredRecoveryIds.length < RETIRED_RECOVERY_CAP) {
      state.surrenderRecovery.retiredRecoveryIds.push(recoveryId);
    }
  }
  return state.surrenderRecovery;
}

function legacyCivilianRecoveryId(receipt) {
  if (!receipt || receipt.shape !== 'civilian_freight_recovery' || typeof receipt.id !== 'string') return null;
  const splitAt = receipt.id.lastIndexOf(':');
  if (splitAt <= 0) return null;
  const recoveryId = receipt.id.slice(0, splitAt);
  return recoveryId.startsWith('civilian-recovery:') ? recoveryId : null;
}

const SPARED_DEBT_CAUSES = new Set(['spared', 'spared_escape', 'escaped_custody', 'executed_prisoner']);

// The spared-debt bridge. aceMemory mints the deterministic pilot name at surrender time and
// stamps it on the hull (data.sparedPilot); the debt id is pilot_<entityId>. Prefer the stamp
// (it was minted for THIS hull instance); otherwise recompute — and always name-match, because
// numeric entity ids recycle and a fresh hull must never settle a stranger's debt.
function sparedDebtFor(state, entity) {
  if (!entity) return null;
  const data = entity.data || {};
  const stamped = data.sparedPilot || data.promotedPilot || null;
  const id = stamped && stamped.id ? String(stamped.id) : promotedPilotIdFor(entity.id);
  const debt = pendingMoralDebt(state, id);
  if (!debt || !SPARED_DEBT_CAUSES.has(debt.cause)) return null;
  const seed = Number(state.meta && state.meta.seed);
  const minted = promotedPilotIdentity(Number.isFinite(seed) ? seed : 0, entity.id);
  if (debt.name !== minted.name && (!stamped || debt.name !== stamped.name)) return null;
  return debt;
}

function settleSparedDebt(state, entity, how) {
  const debt = sparedDebtFor(state, entity);
  if (!debt) return null;
  return settleMoralDebt(state, debt.id, how);
}

function seedOf(state) {
  const seed = Number(state.meta && state.meta.seed);
  return Number.isFinite(seed) ? seed : 0;
}

function stampSparedIdentity(entity, id, name, now) {
  const data = entity.data || (entity.data = {});
  const ai = data.ai || (data.ai = {});
  if (!ai.name) ai.name = name;
  if (!data.callsign) data.callsign = name;
  if (!data.name) data.name = name;
  if (!data.sparedPilot) data.sparedPilot = { id, name, sparedAt: now };
}

// Escape keeps the debt and makes it angrier: the rope slipped once, the crew comes back heavier.
// Surrenders that never passed through the disengage trigger (direct fsm adoption, saved
// annotations) mint here, through the same deterministic namer, so every escapee has a face.
function ensureEscapeDebt(state, entity, now) {
  const existing = sparedDebtFor(state, entity);
  if (existing) {
    existing.escalationTier = Math.min(3, Math.max(1, existing.escalationTier | 0) + 1);
    existing.escapes = (existing.escapes | 0) + 1;
    return existing;
  }
  const id = promotedPilotIdFor(entity.id);
  const prior = ensureMoralMemory(state).debts[id];
  if (prior) return null; // id squatted (closed ledger or stranger occupant) — escape stays anonymous
  const identity = promotedPilotIdentity(seedOf(state), entity.id);
  stampSparedIdentity(entity, id, identity.name, now);
  const ai = entity.data && entity.data.ai || {};
  const debt = rememberMoralDebt(state, {
    id,
    name: identity.name,
    cause: 'escaped_custody',
    factionId: entity.factionId || 'faction_reach',
    archetype: ai.archetype || 'corsair_raider',
    escalationTier: 1,
    t: now,
    source: 'surrenderRecovery:escaped',
  });
  if (debt) debt.escapes = 1;
  return debt;
}

// A prisoner executed under an open record: the debt survives them, and their crew answers it.
function darkenSlainDebt(state, record, entity, now) {
  let debt = entity ? sparedDebtFor(state, entity) : null;
  if (!debt) {
    // Hull already swept: strict mint-match on the durable id before touching anything.
    const candidate = pendingMoralDebt(state, promotedPilotIdFor(record.entityId));
    const minted = promotedPilotIdentity(seedOf(state), record.entityId);
    if (candidate && SPARED_DEBT_CAUSES.has(candidate.cause) && candidate.name === minted.name) debt = candidate;
  }
  if (debt) {
    debt.disposition = 'vengeful';
    debt.escalationTier = Math.min(3, Math.max(1, debt.escalationTier | 0) + 1);
    debt.cause = 'executed_prisoner';
    return debt;
  }
  if (pendingMoralDebt(state, promotedPilotIdFor(record.entityId))) return null;
  const id = promotedPilotIdFor(record.entityId);
  const prior = ensureMoralMemory(state).debts[id];
  if (prior) return null; // closed ledger stays closed — never resurrect it for a recycled id
  const identity = promotedPilotIdentity(seedOf(state), record.entityId);
  if (entity) stampSparedIdentity(entity, id, identity.name, now);
  return rememberMoralDebt(state, {
    id,
    name: identity.name,
    cause: 'executed_prisoner',
    factionId: (entity && entity.factionId) || record.factionId || 'faction_reach',
    archetype: (entity && entity.data && entity.data.ai && entity.data.ai.archetype) || 'corsair_raider',
    disposition: 'vengeful',
    escalationTier: 2,
    t: now,
    source: 'surrenderRecovery:executed',
  });
}

function entityFor(state, id) {
  return id == null || !state.entities || typeof state.entities.get !== 'function' ? null : state.entities.get(id) || null;
}

function recordForEntity(own, entityId) {
  return own && own.records && own.records[recordKeyForEntity(entityId)] || null;
}

function recordForDurableId(own, durableId) {
  if (!own || !own.records || !durableId) return null;
  for (const record of Object.values(own.records)) {
    if (record && record.id === durableId) return record;
  }
  return null;
}

function recordKeyForEntity(entityId) {
  return `surrender:${entityId}`;
}

function durableWorldEntity(state, entity) {
  const data = entity && entity.data;
  const worldRecordId = data && data.worldRecordId;
  if (typeof worldRecordId === 'string' && worldRecordId
    && data.ceresActivityCast === true && data.ceresActivityJobOwned === true) return true;
  const byId = state && state.world && state.world.records && state.world.records.byId;
  const record = typeof worldRecordId === 'string' && worldRecordId && byId && byId[worldRecordId];
  return !!(record && record.recordId === worldRecordId && record.alive !== false
    && record.sectorId === (data.homeSectorId || data.sectorId || state.world.currentSectorId));
}

function rejectDuplicateCivilianIdentity(entity, durableId) {
  if (!entity) return;
  const data = entity.data || (entity.data = {});
  const previous = data.surrenderRecovery && typeof data.surrenderRecovery === 'object'
    ? data.surrenderRecovery
    : {};
  relinquishAnnotatedPersistence(entity, previous);
  data.surrenderRecovery = {
    ...previous,
    id: durableId,
    recoveryKind: RECOVERY_CIVILIAN_DISABLED,
    phase: 'lost',
    lostReason: 'duplicate_identity',
    ownedPersistent: false,
    instruction: 'Duplicate freight identity rejected; this hull cannot settle recovery.',
  };
}

function rejectSavedCivilianIdentity(entity, annotation, reason) {
  if (!entity) return;
  relinquishAnnotatedPersistence(entity, annotation);
  const data = entity.data || (entity.data = {});
  data.surrenderRecovery = {
    ...(annotation && typeof annotation === 'object' ? annotation : {}),
    recoveryKind: RECOVERY_CIVILIAN_DISABLED,
    phase: 'lost',
    lostReason: reason,
    ownedPersistent: false,
    instruction: 'Invalid saved freight recovery rejected; this hull cannot settle recovery.',
  };
}

function relinquishAnnotatedPersistence(entity, annotation) {
  if (!entity || !annotation || annotation.ownedPersistent !== true) return false;
  annotation.ownedPersistent = false;
  const handoff = entity.data && entity.data.freightCustodyPersistence;
  if (handoff && typeof handoff === 'object') return false;
  if (entity.flags) delete entity.flags.persistent;
  return true;
}

function eligibleCommon(entity, state) {
  if (!entity || entity.alive === false || entity.id === state.playerId || !['ship', 'drone'].includes(entity.type)) return false;
  const data = entity.data || {};
  if (data.shipjackCustody === 'player') return false;
  const ai = data.ai || {};
  if (data.boss?.kind === 'sector' || data.encounterBoss || data.aceMemory
    || ai.isBoss || ai.fanatic || ai.ace || ai.moraleImmune || ai.surrenderImmune) return false;
  const authored = [ai.archetype, ai.aiArchetype, ai.role, ai.spawnContext, ai.encounterKind, data.aiArchetype, data.role]
    .filter(Boolean).join(' ').toLowerCase();
  if (/(^|[\s_-])(boss|miniboss|fanatic)([\s_-]|$)/.test(authored)
    || authored.includes('named_hunter') || authored.includes('ace_return')) return false;
  return true;
}

function eligibleSurrender(entity, state) {
  if (!eligibleCommon(entity, state)) return false;
  const ai = entity.data && entity.data.ai || {};
  return ai.fsm === 'surrender' && ai.passive === true;
}

function eligibleDriveRecovery(entity, state, requireHostile = false) {
  if (!eligibleCommon(entity, state) || !driveDisabled(state, entity.id)) return false;
  return !requireHostile || isHostileToPlayer(entity, playerTeam(state), state);
}

function eligibleCivilianRecovery(entity, state, expectedManifest = null) {
  if (!eligibleCommon(entity, state) || entity.type !== 'ship' || entity.team !== 2
    || !driveDisabled(state, entity.id)) return false;
  const data = entity.data || {};
  const ai = data.ai || {};
  if (isHostileToPlayer(entity, playerTeam(state), state)) return false;
  if (ai.passive !== true) return false;
  if (data.missionId != null || data.missionTargetSlot != null || data.contractId != null
    || data.isMissionTarget === true || ai.missionId != null || ai.missionTarget === true) return false;
  const authoredRole = [data.trafficRole, data.role, ai.encounterRole, ai.role]
    .find((value) => typeof value === 'string' && value.trim());
  if (!authoredRole || !/(^|[\s_-])(hauler|freight|freighter|ore_carrier)([\s_-]|$)/i.test(authoredRole)) return false;
  const manifest = civilianManifestFor(entity);
  if (!manifest || !sameManifestIdentity(manifest, expectedManifest || manifest)) return false;
  const custody = data.freightCustody;
  if (custody && (
    custody.status !== 'carrier'
    || custody.carrierId !== entity.id
    || custody.manifestId !== manifest.manifestId
    || (data.predationIdentityKey && custody.carrierIdentityKey !== data.predationIdentityKey)
  )) return false;
  return manifest.totalQty > 0;
}

function eligibleRecovery(entity, state, recoveryKind, requireHostile = false) {
  if (recoveryKind === RECOVERY_CIVILIAN_DISABLED) return eligibleCivilianRecovery(entity, state);
  if (recoveryKind === RECOVERY_DRIVE_DISABLED) return eligibleDriveRecovery(entity, state, requireHostile);
  return eligibleSurrender(entity, state);
}

function eligibleActiveRecovery(entity, state, record) {
  return record.recoveryKind === RECOVERY_CIVILIAN_DISABLED
    ? eligibleCivilianRecovery(entity, state, record.manifest)
    : eligibleRecovery(entity, state, record.recoveryKind, false);
}

function driveDisabled(state, entityId) {
  const runtime = state && state.combat && state.combat.entities
    ? state.combat.entities[String(entityId)]
    : null;
  const drive = runtime && runtime.subsystems && runtime.subsystems.subsystem_drive;
  return !!(drive && drive.effectiveDisabled === true && runtime.capabilities && runtime.capabilities.drive === false);
}

function playerTeam(state) {
  const player = entityFor(state, state.playerId);
  return player && player.team != null ? player.team : 0;
}

function terminalAnnotation(annotation) {
  return !!(annotation && ['custody', 'recovered', 'escaped', 'lost'].includes(annotation.phase));
}

function restoredCivilianPhase(state, targetId) {
  const attachment = canonicalPlayerAttachment(state, targetId);
  if (!attachment) return 'awaiting_tether';
  const restLength = Number(attachment.restLength);
  return Number.isFinite(restLength) && restLength <= SURRENDER_SECURE_REEL_WU
    ? 'secured'
    : 'tethered';
}

// CRT-02: the far end of the prize. A rival line is live while the kernel still holds
// it active between the rival hull and the prize — the same record the physics break
// authority reads, so the contest ends exactly when the line does (overload or cut).
function rivalAttachmentLive(state, attachmentId, rivalId, targetId) {
  const byId = state && state.combat && state.combat.attachments && state.combat.attachments.byId;
  const attachment = attachmentId != null && byId && typeof byId === 'object'
    ? byId[String(attachmentId)]
    : null;
  return !!(attachment && attachment.state === 'active'
    && attachment.ownerId === rivalId && attachment.targetId === targetId
    && rivalId !== state.playerId);
}

function contestLineLive(state, record) {
  if (!record || !record.contest) return false;
  return rivalAttachmentLive(state, record.contest.attachmentId, record.contest.rivalId, record.entityId);
}

function clearContest(record) {
  if (record) record.contest = null;
}

// Player words never carry a raw id: the public recovery record already prefers the
// hull's data name, and the rival is named the same way.
function displayNameFor(state, rival) {
  const data = rival && rival.data;
  const name = data && (data.name || data.shipName || data.callsign || (data.ai && data.ai.name));
  if (typeof name === 'string' && name.trim()) return name.trim().slice(0, 80);
  return 'A rival hunter';
}

function contestClearedInstruction(record) {
  return record.phase === 'secured'
    ? 'Custody lock secure. Tow this hull into a lawful station ring.'
    : 'Hold massline reel until the custody lock engages.';
}

function canonicalPlayerAttachment(state, targetId, attachmentId = null) {
  const byId = state && state.combat && state.combat.attachments && state.combat.attachments.byId;
  if (!byId || typeof byId !== 'object') return null;
  const expectedId = attachmentId == null ? null : String(attachmentId);
  const candidates = Object.values(byId)
    .filter((attachment) => attachment && attachment.state === 'active'
      && attachment.ownerId === state.playerId && attachment.targetId === targetId
      && (expectedId == null || String(attachment.id) === expectedId))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return candidates[0] || null;
}

function custodyReward(entity) {
  const bounty = Math.max(0, Math.round(Number(entity && entity.data && entity.data.bountyCr) || 0));
  return Math.max(75, Math.min(1200, Math.round(bounty * 0.6)));
}

function civilianRecoveryReward(manifest) {
  const qty = Math.max(0, Math.floor(Number(manifest && manifest.totalQty) || 0));
  return Math.max(90, Math.min(600, 90 + qty * 6));
}

function civilianManifestFor(entity) {
  const raw = entity && entity.data && entity.data.cargoManifest;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const manifestId = boundedIdentity(raw.manifestId);
  const freighterKey = boundedIdentity(raw.freighterKey);
  if (!manifestId || !freighterKey || !Array.isArray(raw.lines)
    || raw.lines.length > CIVILIAN_MANIFEST_LINE_CAP) return null;
  const lines = [];
  let totalQty = 0;
  for (const rawLine of raw.lines) {
    if (!rawLine || typeof rawLine !== 'object') return null;
    const commodityId = boundedIdentity(rawLine.commodityId);
    const rawQty = Number(rawLine.qty);
    if (!commodityId || !Number.isFinite(rawQty) || rawQty < 0 || !Number.isInteger(rawQty)) return null;
    if (rawQty === 0) continue;
    const qty = rawQty;
    totalQty += qty;
    if (totalQty > CIVILIAN_MANIFEST_QTY_CAP) return null;
    lines.push({ commodityId, qty });
  }
  lines.sort((a, b) => a.commodityId.localeCompare(b.commodityId));
  return {
    manifestId,
    freighterKey,
    role: boundedIdentity(raw.role) || 'hauler',
    lines,
    totalQty,
  };
}

function boundedIdentity(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text ? text.slice(0, 160) : null;
}

function sameManifestIdentity(a, b) {
  return !!(a && b && a.manifestId === b.manifestId && a.freighterKey === b.freighterKey);
}

function sameManifestContents(a, b) {
  if (!sameManifestIdentity(a, b) || a.role !== b.role || a.totalQty !== b.totalQty
    || a.lines.length !== b.lines.length) return false;
  return a.lines.every((line, index) => line.commodityId === b.lines[index].commodityId
    && line.qty === b.lines[index].qty);
}

function validSavedCivilianAnnotation(annotation, manifest) {
  if (!annotation || annotation.recoveryKind !== RECOVERY_CIVILIAN_DISABLED || !manifest) return false;
  return boundedIdentity(annotation.manifestId) === manifest.manifestId
    && boundedIdentity(annotation.freighterKey) === manifest.freighterKey
    && Number.isInteger(annotation.startedTick) && annotation.startedTick >= 0
    && Number.isFinite(Number(annotation.deadlineAt)) && Number(annotation.deadlineAt) >= 0;
}

function civilianRecoveryId(manifestId, startedTick) {
  const tick = Math.max(0, Math.floor(Number(startedTick) || 0));
  return `civilian-recovery:${manifestId}:${tick}`;
}

function civilianReceipt(record, entity, now, outcome, extra = {}) {
  const manifest = record.manifest || civilianManifestFor(entity) || {
    manifestId: null, freighterKey: null, role: 'hauler', lines: [], totalQty: 0,
  };
  return {
    id: `${record.id}:${outcome}`,
    recoveryId: record.id,
    shape: 'civilian_freight_recovery',
    outcome,
    recoveryKind: RECOVERY_CIVILIAN_DISABLED,
    entityId: entity && entity.id != null ? entity.id : record.entityId,
    factionId: record.factionId || entity && entity.factionId || null,
    authorityFactionId: extra.authorityFactionId || record.authorityFactionId || null,
    stationId: extra.stationId || record.stationId || null,
    sectorId: record.sectorId || null,
    manifestId: manifest.manifestId,
    freighterKey: manifest.freighterKey,
    manifest: cloneManifest(manifest),
    remainingQty: manifest.totalQty,
    credits: outcome === 'recovered' ? record.rewardCr : 0,
    killerId: extra.killerId == null ? null : extra.killerId,
    startedTick: record.startedTick,
    startedAt: record.startedAt,
    deadlineAt: record.deadlineAt,
    securedAt: record.securedAt,
    t: now,
    text: civilianReceiptText(outcome),
  };
}

function cloneManifest(manifest) {
  return {
    manifestId: manifest.manifestId,
    freighterKey: manifest.freighterKey,
    role: manifest.role,
    lines: manifest.lines.map((line) => ({ commodityId: line.commodityId, qty: line.qty })),
    totalQty: manifest.totalQty,
  };
}

function civilianReceiptText(outcome) {
  if (outcome === 'recovered') return 'FREIGHT RECOVERED - civilian hull and remaining manifest transferred alive.';
  if (outcome === 'drive_restored') return 'FREIGHT RECOVERY CLOSED - civilian drive restored before transfer.';
  if (outcome === 'timed_out') return 'FREIGHT RECOVERY LOST - disabled civilian was not secured in time.';
  if (outcome === 'destroyed') return 'FREIGHT RECOVERY LOST - disabled civilian was destroyed.';
  if (outcome === 'sector_exit') return 'FREIGHT RECOVERY ABANDONED - pilot left the incident sector.';
  if (outcome === 'new_game' || outcome === 'game_started' || outcome === 'reset') {
    return 'FREIGHT RECOVERY ABANDONED - run boundary closed the incident.';
  }
  if (outcome === 'tether_broke') return 'FREIGHT RECOVERY ABANDONED - the Massline connection broke.';
  return 'FREIGHT RECOVERY ABANDONED - the Massline connection was released.';
}

function civilianLossInstruction(outcome) {
  if (outcome === 'drive_restored') return 'Drive restored; civilian recovery window closed.';
  if (outcome === 'timed_out') return 'Civilian recovery window expired without inventing escape thrust.';
  if (outcome === 'destroyed') return 'Civilian recovery failed; freighter destroyed.';
  if (outcome === 'sector_exit') return 'Civilian recovery abandoned on sector departure.';
  if (outcome === 'new_game' || outcome === 'game_started' || outcome === 'reset') return 'Civilian recovery closed at run reset.';
  if (outcome === 'identity_invalid') return 'Civilian manifest identity changed; recovery closed.';
  if (outcome === 'tether_broke') return 'Civilian recovery abandoned when the Massline broke.';
  return 'Civilian recovery abandoned when the Massline was released.';
}

function annotate(entity, record, instruction) {
  const data = entity.data || (entity.data = {});
  data.surrenderRecovery = {
    id: record.id,
    recoveryKind: record.recoveryKind,
    phase: record.phase,
    instruction,
    escapeAt: record.escapeAt,
    deadlineAt: record.deadlineAt,
    startedTick: record.startedTick,
    sectorId: record.sectorId || null,
    stationId: record.stationId || null,
    destinationStationId: record.destinationStationId || null,
    rewardCr: record.rewardCr,
    lostReason: record.lostReason || null,
    manifestId: record.manifest && record.manifest.manifestId || null,
    freighterKey: record.manifest && record.manifest.freighterKey || null,
    manifest: record.manifest ? cloneManifest(record.manifest) : null,
    ownedPersistent: record.ownedPersistent === true,
  };
}

function releaseOwnedPersistence(entity, record) {
  if (!entity || !record || record.ownedPersistent !== true) return false;
  record.ownedPersistent = false;
  const data = entity.data || {};
  if (data.surrenderRecovery && data.surrenderRecovery.id === record.id) {
    data.surrenderRecovery.ownedPersistent = false;
  }
  // Freight custody may have adopted the same live carrier after C opened its recovery. Its marker
  // is an explicit persistence handoff: keep the flag until that coordinator reaches a terminal
  // outcome, while relinquishing C's ownership immediately.
  if (data.freightCustodyPersistence && typeof data.freightCustodyPersistence === 'object') return false;
  if (!entity.flags) return false;
  delete entity.flags.persistent;
  return true;
}

function publicRecord(record, entity) {
  return {
    id: record.id,
    entityId: record.entityId,
    label: entity && entity.data && (entity.data.name || entity.data.shipName || entity.data.callsign)
      || (record.recoveryKind === RECOVERY_CIVILIAN_DISABLED
        ? 'Disabled civilian freighter'
        : record.recoveryKind === RECOVERY_DRIVE_DISABLED ? 'Disabled ship' : 'Surrendered ship'),
    recoveryKind: record.recoveryKind,
    phase: record.phase,
    reason: record.reason,
    rewardCr: record.rewardCr,
    escapeAt: record.escapeAt,
    deadlineAt: record.deadlineAt,
    manifestId: record.manifest && record.manifest.manifestId || null,
    freighterKey: record.manifest && record.manifest.freighterKey || null,
    remainingQty: record.manifest && record.manifest.totalQty || 0,
    destinationStationId: record.destinationStationId || null,
    secureReel_wu: SURRENDER_SECURE_REEL_WU,
    instruction: entity && entity.data && entity.data.surrenderRecovery && entity.data.surrenderRecovery.instruction || null,
    lostReason: record.lostReason || null,
  };
}

function initialInstruction(record) {
  if (record.hunterWritId) return record.phase === 'secured'
    ? `Custody locked. Tow Rook Nine into the Helios ring for ${record.rewardCr} cr.`
    : `Rook Nine · ${record.rewardCr} cr alive. Reel inside 60 m and tow to Helios.`;
  if (record.phase === 'secured') {
    return 'Custody lock secure. Tow this hull into a lawful station ring.';
  }
  if (record.phase === 'tethered') {
    return 'Hold massline reel until the custody lock engages.';
  }
  if (record.recoveryKind === RECOVERY_CIVILIAN_DISABLED) {
    return 'Civilian drive disabled. Latch with massline. Reel inside 60. Tow the manifest to lawful cover.';
  }
  return record.recoveryKind === RECOVERY_DRIVE_DISABLED
    ? 'Drive disabled. Latch with massline. Reel inside 60. Tow to station custody.'
    : 'Latch with massline. Reel inside 60. Tow to station custody.';
}

function reachableCivilianRecoveryDestination(state, entity, requiredStationId = null) {
  if (!state || !entity || !entity.pos) return null;
  const currentSectorId = boundedIdentity(state.world && state.world.currentSectorId);
  if (!currentSectorId) return null;
  const player = entityFor(state, state.playerId);
  const authoredMaxSpeed = Number(player && player.maxSpeed);
  const maxSpeed = Number.isFinite(authoredMaxSpeed) && authoredMaxSpeed > 0
    ? authoredMaxSpeed
    : CIVILIAN_RECOVERY_FALLBACK_SPEED_WU_S;
  const maxTravelWU = maxSpeed * CIVILIAN_RECOVERY_WINDOW_S;
  return lawfulRecoveryDestination(state, entity, {
    currentSectorId,
    requiredStationId,
    maxTravelWU,
  });
}

function lawfulRecoveryDestination(state, entity, {
  currentSectorId = null,
  requiredStationId = null,
  maxTravelWU = Infinity,
} = {}) {
  if (!state || !entity || !entity.pos) return null;
  const stations = queryLane(state, 'stations', _recoveryDestinationScratch, 'list');
  const seen = new Set();
  const candidates = [];

  for (let si = 0; si < stations.length; si++) {
    const probe = stations[si];
    if (!probe || probe.alive === false || probe.type !== 'station' || !probe.pos) continue;
    if (currentSectorId && boundedIdentity(probe.data && probe.data.sectorId) !== currentSectorId) continue;
    const jurisdiction = protectedStationAt(state, probe);
    if (!jurisdiction || !jurisdiction.stationId || seen.has(jurisdiction.stationId)) continue;
    if (requiredStationId && String(jurisdiction.stationId) !== requiredStationId) continue;
    let anchor = null;
    if (jurisdiction.entityId != null) {
      anchor = entityFor(state, jurisdiction.entityId);
    } else {
      for (let k = 0; k < stations.length; k++) {
        const station = stations[k];
        if (station && String(station.data && station.data.stationId
          || station.stationId || station.id) === String(jurisdiction.stationId)) { anchor = station; break; }
      }
    }
    if (!anchor || anchor.alive === false || !anchor.pos) continue;
    seen.add(jurisdiction.stationId);
    const dx = Number(entity.pos.x) - Number(anchor.pos.x);
    const dz = Number(entity.pos.z) - Number(anchor.pos.z);
    if (!Number.isFinite(dx) || !Number.isFinite(dz)) continue;
    const radius = Math.max(0, Number(jurisdiction.radius) || 0);
    const travelWU = Math.max(0, Math.hypot(dx, dz) - radius);
    if (travelWU <= maxTravelWU) candidates.push({
      stationId: String(jurisdiction.stationId),
      factionId: jurisdiction.factionId || null,
      travelWU,
    });
  }
  _recoveryDestinationScratch.length = 0;

  candidates.sort((a, b) => a.travelWU - b.travelWU || a.stationId.localeCompare(b.stationId));
  return candidates[0] || null;
}

/** The squadmate that comes for the tow: a still-free ship of the prisoner's own squad,
 *  deterministic lowest id. A surrendered, fleeing, towing, or job-bound mate stays home. */
function pickSquadRescuer(state, prisoner, squadId, lines) {
  if (!state || !prisoner || !squadId) return null;
  let best = null;
  const order = Array.isArray(state.entityList) ? 'list' : (state.entities ? 'map' : 'list');
  const list = queryTypes(state, RECOVERY_SQUAD_TYPES, _squadRescuerScratch, order);
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    if (!entity || entity.id === prisoner.id || entity.alive === false) continue;
    if (!entity.pos) continue;
    const data = entity.data || {};
    const ai = data.ai || {};
    if (ai.squadId !== squadId) continue;
    if (ai.fsm === 'surrender' || ai.fsm === 'flee') continue;
    if (data.squadRescue || data.jobId || data.npcTowAttachmentId) continue;
    if (lines && typeof lines.listForEntity === 'function' && lines.listForEntity(entity.id).length) continue;
    const dx = entity.pos.x - prisoner.pos.x;
    const dz = entity.pos.z - prisoner.pos.z;
    if (dx * dx + dz * dz > SQUAD_RESCUE_WAKE_WU * SQUAD_RESCUE_WAKE_WU) continue;
    if (!best || entity.id < best.id) best = entity;
  }
  _squadRescuerScratch.length = 0;
  return best;
}

function awayFrom(entity, player) {
  const dx = (entity.pos && entity.pos.x || 0) - (player && player.pos && player.pos.x || 0);
  const dz = (entity.pos && entity.pos.z || 0) - (player && player.pos && player.pos.z || 0);
  const length = Math.hypot(dx, dz) || 1;
  return { x: dx / length, z: dz / length };
}

export default surrenderRecovery;
