// Physical derelict recovery encounter.
//
// Scanner investigation earns a real wreck, but not omniscience: a second close pulse identifies
// condition and ownership. The player then resolves any telegraphed reactor hazard, stabilizes the
// wreck with a massline or a careful station-keeping hold, and chooses rescue / black box / strip.
// This system owns only state.recoveryEncounters and wreck recovery annotations. Cargo, credits and
// reputation stay behind their canonical authorities. The only hostile branch is the authored,
// post-scan 10% still-powered surprise; it requests one defense drone through world spawn authority.

import { hash32 } from '../core/rng.js';
import { CONTACT_HAIL_RANGE } from '../data/contactHail.js';
import { SECTOR_BY_ID } from '../data/sectors.js';
import { WRECK_COLLIDER_PROPORTIONS } from '../data/wreckClasses.js';
import { indexedTypeScan } from '../world/livingWorldViews.js';
import { entityIndexMarked } from '../core/entityIndexRead.js';

const STATE_VERSION = 1;
const SCAN_RANGE_WU = 260;
const HOLD_RANGE_WU = 90;
// One plain plea when the player comes into the contact hail span. Not a status code.
export const RECOVERY_ROPE_HAIL = 'We\'re dead in the drift. Throw us a rope.';
const HOLD_RELATIVE_SPEED = 8;
const STABILIZE_S = 2.5;
const HAZARD_WINDOW_S = 12;
const TOW_CLEAR_WU = 260;
const RECEIPT_CAP = 32;
const CONCORD_FACTION_ID = 'faction_scn';

const CHOICE = Object.freeze({
  rescue: Object.freeze({ credits: 620, rep: 12, cargo: Object.freeze({}) }),
  blackbox: Object.freeze({ credits: 360, rep: 4, cargo: Object.freeze({ cmdty_salvage_electronics: 1 }) }),
  strip: Object.freeze({ credits: 120, rep: 0, cargo: Object.freeze({ cmdty_salvage_electronics: 2, cmdty_scrap_metal: 2 }) }),
});
const LUNG_OF_CHARON_CASE = Object.freeze({
  sectorId: 'sector_charon_expanse',
  salvagePointId: 'poi_charon_tether_wreck',
  recoveryId: 'recovery:poi_charon_tether_wreck',
  targetRef: 'landmark_c7_lung_of_charon',
  artifactId: 'case:lung-of-charon:recovery:poi_charon_tether_wreck',
  title: 'The Lung of Charon',
  bodyByOutcome: Object.freeze({
    rescue: 'The hab-pod survivors were recovered alive. The snapped tether is logged as a completed rescue.',
    blackbox: 'The hab-pod black box was secured. The snapped tether incident is closed without a second claim.',
    strip: 'The snapped hab-pod was stripped for components. The survivor signal is closed in the case record.',
    abandoned: 'The incident was abandoned on departure from Charon Expanse. No recovery settlement was issued.',
    failed: 'The Lung of Charon recovery closed without a settlement.',
  }),
});

function freshState() {
  return { schemaVersion: STATE_VERSION, records: {}, outcomes: {}, receipts: [], activeId: null };
}

function ensureState(state) {
  if (!state.recoveryEncounters || typeof state.recoveryEncounters !== 'object') state.recoveryEncounters = freshState();
  const own = state.recoveryEncounters;
  own.schemaVersion = STATE_VERSION;
  if (!own.records || typeof own.records !== 'object' || Array.isArray(own.records)) own.records = {};
  if (!own.outcomes || typeof own.outcomes !== 'object' || Array.isArray(own.outcomes)) own.outcomes = {};
  if (!Array.isArray(own.receipts)) own.receipts = [];
  return own;
}

function positionOf(value) {
  return { x: Number(value && value.x) || 0, z: Number(value && value.z) || 0 };
}

function distance(a, b) {
  return Math.hypot((a && a.x || 0) - (b && b.x || 0), (a && a.z || 0) - (b && b.z || 0));
}

// Salvage stubs are born at 1/1, which is already "full", so a taut rope would add nothing.
// Open the max once and leave whatever hull is already there. A later tick must not reset it.
function ensureRepairableHull(wreck) {
  const hullMax = Number(wreck.hullMax);
  if (Number.isFinite(hullMax) && hullMax > 1) return;
  const hull = Number(wreck.hull);
  wreck.hullMax = 100;
  if (!Number.isFinite(hull) || hull <= 0 || hull >= 100) wreck.hull = 40;
}

function relativeSpeed(a, b) {
  return Math.hypot((a && a.x || 0) - (b && b.x || 0), (a && a.z || 0) - (b && b.z || 0));
}

function cloneMap(value) {
  const out = {};
  for (const [key, amount] of Object.entries(value || {})) out[key] = Math.max(0, Math.floor(Number(amount) || 0));
  return out;
}

function recordClone(record, { clearEntity = false } = {}) {
  if (!record || typeof record !== 'object') return null;
  const { _lastReadoutSignature: _runtimeSignature, ...durable } = record;
  return {
    ...durable,
    entityId: clearEntity ? null : (record.entityId == null ? null : record.entityId),
    pos: positionOf(record.pos),
    rewardPlan: record.rewardPlan ? { ...record.rewardPlan, cargo: cloneMap(record.rewardPlan.cargo) } : null,
    recoveredCargo: cloneMap(record.recoveredCargo),
  };
}

function receiptClone(receipt) {
  if (!receipt || typeof receipt !== 'object') return null;
  return { ...receipt, pos: positionOf(receipt.pos), cargo: cloneMap(receipt.cargo) };
}

function cloneState(own) {
  const records = {};
  const outcomes = {};
  for (const [id, record] of Object.entries(own.records || {})) {
    const clone = recordClone(record, { clearEntity: true });
    if (clone) records[id] = clone;
  }
  for (const [id, receipt] of Object.entries(own.outcomes || {})) {
    const clone = receiptClone(receipt);
    if (clone) outcomes[id] = clone;
  }
  return {
    schemaVersion: STATE_VERSION,
    records,
    outcomes,
    receipts: (own.receipts || []).map(receiptClone).filter(Boolean).slice(-RECEIPT_CAP),
    activeId: own.activeId && records[own.activeId] && !outcomes[own.activeId] ? own.activeId : null,
  };
}

function normalizeState(data) {
  const source = data && typeof data === 'object' ? data : freshState();
  const normalized = freshState();
  for (const [id, record] of Object.entries(source.records || {})) {
    if (!id || !record || typeof record !== 'object') continue;
    normalized.records[id] = recordClone({ ...record, id }, { clearEntity: true });
  }
  for (const [id, receipt] of Object.entries(source.outcomes || {})) {
    if (!id || !receipt || typeof receipt !== 'object') continue;
    normalized.outcomes[id] = receiptClone({ ...receipt, recoveryId: receipt.recoveryId || id });
  }
  normalized.receipts = (Array.isArray(source.receipts) ? source.receipts : [])
    .map(receiptClone).filter(Boolean).slice(-RECEIPT_CAP);
  normalized.activeId = source.activeId && normalized.records[source.activeId]
    && !normalized.outcomes[source.activeId] ? source.activeId : null;
  return normalized;
}

function committedRecoveryChoice(record) {
  const choice = record && record.rewardPlan && record.rewardPlan.choice;
  return CHOICE[choice] && Object.values(record.recoveredCargo || {}).some(amount => amount > 0)
    ? choice : null;
}

function publicReadout(record, state) {
  if (!record) return null;
  return {
    recoveryId: record.id,
    phase: record.phase,
    sectorId: record.sectorId,
    entityId: record.entityId,
    pos: positionOf(record.pos),
    classification: record.classification,
    condition: record.scanned ? record.condition : null,
    conditionLabel: record.scanned ? record.conditionLabel : 'UNIDENTIFIED DERELICT',
    ownership: record.scanned ? record.ownership : null,
    legalStatus: record.scanned ? record.legalStatus : null,
    hasSurvivor: record.scanned ? !!record.hasSurvivor : null,
    poweredSurprise: record.scanned ? record.poweredSurprise || null : null,
    hazard: record.scanned ? record.hazard : null,
    hazardRemaining_s: record.phase === 'hazard'
      ? Math.max(0, Number((record.hazardDueAt - Number(state.simTime || 0)).toFixed(1))) : null,
    stabilization: Number(Math.max(0, Math.min(1, (record.stabilizeProgress_s || 0) / STABILIZE_S)).toFixed(3)),
    stabilizationMode: record.stabilizationMode || null,
    stabilizeRequired_s: STABILIZE_S,
    retryReason: record.retryReason || null,
    committedChoice: committedRecoveryChoice(record),
    towClear_wu: TOW_CLEAR_WU,
  };
}

function sourcePointId(payload, wreck) {
  const data = wreck && wreck.data || {};
  return String(data.salvagePointId || payload.sourceId || payload.signalId || payload.id || 'unknown');
}

function entityForSalvagePoint(state, salvagePointId) {
  if (!salvagePointId) return null;
  // POI wreck markers (e.g. poi_charon_tether_wreck) are spawned as type 'fx', not 'wreck',
  // so the rebind domain is the wrecks bucket plus fx markers carrying salvagePointId.
  // Sort-pocket bodies sharing the point id are skipped: only the host body can
  // carry a recovery record (isRecoveryHostBody below).
  const index = state && state.entityIndex;
  const indexed = !!(entityIndexMarked(index) && index.ready === true
    && Array.isArray(index.wrecks) && Array.isArray(index.fx));
  const lists = indexed ? [index.wrecks, index.fx] : [indexedTypeScan(state, 'wrecks')];
  for (const list of lists) {
    for (let i = 0; i < list.length; i++) {
      const entity = list[i];
      if (entity && entity.alive !== false && isRecoveryHostBody(entity)
        && entity.data && String(entity.data.salvagePointId || '') === String(salvagePointId)) {
        return entity;
      }
    }
  }
  return null;
}

function recoveryIdFor(pointId) {
  return `recovery:${String(pointId).replace(/[^a-zA-Z0-9:_-]/g, '_')}`;
}

// Salvage's host test (salvage._entityForPoint's hostOnly accepts, salvage.js:310):
// a sort core, its debris ring and its cradle share the parent point's
// salvagePointId but none is the host — every pocket body carries sortPocketId
// (salvage._makeSortPocket). recoveryEncounter's carrier domain extends
// salvage's wreck-only hosts with the fx POI markers entityForSalvagePoint
// already walks (e.g. the Lung of Charon marker), so its host test is the same
// test over that wider domain: a wreck/fx body with no sortPocketId.
function isRecoveryHostBody(entity) {
  if (!entity || entity.alive === false) return false;
  if (entity.type !== 'wreck' && entity.type !== 'fx') return false;
  return !(entity.data && entity.data.sortPocketId);
}

// A remembered body id is not a ledger reference — ids recycle, so an occupant is this
// record's body only while its own stamps still name the record (the same verification
// salvage._entityForPoint applies to its point pins). A contradicting stamp on either
// key refuses the match even when the other key agrees. A pocket body sharing the
// point id is refused outright however its stamps read: it is never the carrier.
function wreckMatchesRecord(wreck, record) {
  if (!wreck || wreck.alive === false || !record) return false;
  return isRecoveryHostBody(wreck) && wreckIdentityMatches(wreck, record);
}

function wreckIdentityMatches(wreck, record) {
  const data = wreck.data || {};
  const pointStamp = data.salvagePointId != null ? String(data.salvagePointId) : null;
  const recordStamp = data.recoveryEncounterId != null ? String(data.recoveryEncounterId) : null;
  const wantPoint = record.salvagePointId != null ? String(record.salvagePointId) : null;
  const wantRecord = record.id != null ? String(record.id) : null;
  if (pointStamp != null && wantPoint != null && pointStamp !== wantPoint) return false;
  if (recordStamp != null && wantRecord != null && recordStamp !== wantRecord) return false;
  return (wantPoint != null && pointStamp === wantPoint) || (wantRecord != null && recordStamp === wantRecord);
}

function sectorFaction(sectorId) {
  const sector = SECTOR_BY_ID.get(sectorId);
  return sector && sector.factionId || null;
}

function isLungOfCharonRecord(record) {
  return !!(record
    && record.id === LUNG_OF_CHARON_CASE.recoveryId
    && record.sectorId === LUNG_OF_CHARON_CASE.sectorId
    && record.salvagePointId === LUNG_OF_CHARON_CASE.salvagePointId);
}

function lungCaseArtifact(record, receipt) {
  if (!isLungOfCharonRecord(record)) return null;
  const outcome = String(receipt && receipt.outcome || record.outcome || 'closed');
  const body = LUNG_OF_CHARON_CASE.bodyByOutcome[outcome]
    || `The Lung of Charon recovery closed as ${outcome.replace(/_/g, ' ')}.`;
  return {
    id: LUNG_OF_CHARON_CASE.artifactId,
    title: LUNG_OF_CHARON_CASE.title,
    body,
  };
}

export function recoveryPowerSurprise(seed, recoveryId) {
  const powered = hash32(seed || 1, recoveryId, 'recovery-powered-surprise') % 10 === 0;
  if (!powered) return null;
  const trustRoll = hash32(seed || 1, recoveryId, 'recovery-powered-trust') % 10;
  return trustRoll < 6 ? 'survivor' : 'defense_drone';
}

function classifyRecord(state, record, wreck) {
  const data = wreck && wreck.data || {};
  const roll = hash32(state.meta && state.meta.seed || 1, record.id, 'recovery-condition');
  const parentType = String(data.parentType || '').toLowerCase();
  const claimedFaction = data.factionId || wreck && wreck.factionId || sectorFaction(record.sectorId);
  const military = parentType === 'military' || data.restrictedSalvage === true;
  const explicitSurvivor = record.sourceKind === 'distress' || parentType === 'survivor_pod' || !!data.survivorPod;
  const poweredSurprise = explicitSurvivor ? null
    : recoveryPowerSurprise(state.meta && state.meta.seed || 1, record.id);
  const hasSurvivor = explicitSurvivor || poweredSurprise === 'survivor'
    || (!poweredSurprise && roll % 5 === 1);
  const hazard = !hasSurvivor && !poweredSurprise && roll % 4 === 0 ? 'reactor_leak' : null;
  const legalStatus = military ? 'restricted' : (claimedFaction && roll % 3 === 0 ? 'claimed' : 'open');
  const condition = poweredSurprise === 'defense_drone' ? 'defense_online'
    : hasSurvivor ? 'life_support' : hazard ? 'unstable' : (roll % 2 ? 'fractured' : 'stable');
  return {
    hasSurvivor,
    poweredSurprise,
    hazard,
    legalStatus,
    claimantFactionId: claimedFaction || null,
    ownership: legalStatus === 'open' ? 'OPEN SALVAGE' : legalStatus === 'restricted' ? 'RESTRICTED RECOVERY' : 'REGISTERED CLAIM',
    condition,
    conditionLabel: poweredSurprise === 'defense_drone' ? 'POWERED DEFENSE · DRONE WAKE'
      : hasSurvivor ? 'LIFE SIGNS · POD INTACT'
        : hazard ? 'REACTOR LEAK · CORE LIVE'
          : condition === 'fractured' ? 'FRACTURED HULL · LOAD SHIFT' : 'STABLE HULK · SYSTEMS COLD',
  };
}

export const recoveryEncounter = {
  name: 'recoveryEncounter',

  init(ctx) {
    // Drain the previous binding before overwriting the list: a rebind must
    // not stack a second generation of handlers on the live bus (L2).
    this._drainListeners();
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers || {};
    this.registry = ctx.registry;
    this._unsubs = [];
    this._ropeHailed = new Set();
    ensureState(this.state);
    this._listen('signal:investigated', (payload) => this._onSignalInvestigated(payload || {}));
    this._listen('scan:pulse', () => this._onScanPulse());
    this._listen('recovery:vent', (payload) => this._vent(payload || {}));
    this._listen('recovery:choose', (payload) => this._choose(payload || {}));
    this._listen('salvage:reactorVented', (payload) => this._hazardCleared(payload || {}, 'vented'));
    this._listen('salvage:reactorTowedClear', (payload) => this._hazardCleared(payload || {}, 'towed_clear'));
    this._listen('salvage:reactorBurst', (payload) => this._hazardBurst(payload || {}));
    // INF-072: the tracked wreck can leave the world outside the decision flow — beam
    // stripped or destroyed. Close the call on the event so no immortal marker survives it.
    this._listen('salvage:completed', (payload) => this._onWreckSalvaged(payload || {}));
    this._listen('entity:destroyed', (payload) => this._onWreckGone(payload || {}));
    this._listen('salvage:placed', (payload) => this._rebindSector(payload && payload.sectorId));
    this._listen('sector:exit', (payload) => this._onSectorExit(payload || {}));
    this._listen('sector:enter', (payload) => {
      const sectorId = payload && payload.sectorId;
      // A tail-drained emit carries the epoch of the enter that minted it: a replayed
      // payload whose enterEpoch no longer matches the world's serial is stale — do not
      // adopt-or-spawn its derelict wrecks under the live world's id. Synthetic payloads
      // carry no epoch and always run.
      if (payload && payload.enterEpoch != null && this.state && this.state.world
          && this.state.world.enterSerial != null
          && payload.enterEpoch !== this.state.world.enterSerial) return;
      this._rebindSector(sectorId);
    });
    this._listen('entity:spawned', (payload) => this._onEntitySpawned(payload && payload.entity));
  },

  _listen(event, fn) {
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const unsub = this.bus.on(event, fn);
    if (typeof unsub === 'function') this._unsubs.push(unsub);
  },

  newGame() {
    this.state.recoveryEncounters = freshState();
    if (this._ropeHailed) this._ropeHailed.clear();
  },

  update(dt, state) {
    const own = ensureState(state);
    const record = own.activeId && own.records[own.activeId];
    if (!record || own.outcomes[record.id] || state.mode !== 'flight') return;
    if (record.sectorId !== (state.world && state.world.currentSectorId)) return;
    const wreck = this._wreck(record);
    const player = state.entities && state.entities.get && state.entities.get(state.playerId);
    if (!wreck || wreck.alive === false || !player || player.alive === false) return;
    record.pos = positionOf(wreck.pos);
    this._applyRecordToWreck(record, wreck);
    this._hailForRope(record, wreck, player);

    if (record.phase === 'awaiting_scan' || record.phase === 'decision') {
      this._emitProgress(record);
      return;
    }

    if (record.phase === 'hazard') {
      const unstable = wreck.data && wreck.data.unstableReactor;
      if (unstable && Number.isFinite(Number(unstable.dueAt))) record.hazardDueAt = Number(unstable.dueAt);
      this._emitProgress(record);
      return;
    }
    if (record.phase !== 'stabilizing') return;

    const tether = state.player && state.player.tether;
    const tethered = !!(tether && tether.active && tether.targetId === wreck.id);
    const close = distance(player.pos, wreck.pos) <= HOLD_RANGE_WU;
    const slow = relativeSpeed(player.vel, wreck.vel) <= HOLD_RELATIVE_SPEED;
    const mode = tethered ? 'massline' : close && slow ? 'station_keeping' : null;
    record.stabilizationMode = mode;
    if (mode) record.stabilizeProgress_s = Math.min(STABILIZE_S, (record.stabilizeProgress_s || 0) + dt);
    else record.stabilizeProgress_s = Math.max(0, (record.stabilizeProgress_s || 0) - dt * 0.75);
    if (record.stabilizeProgress_s >= STABILIZE_S) {
      record.phase = 'decision';
      record.stabilizedAt = Number(state.simTime) || 0;
      record.retryReason = null;
      this._emit('recovery:decisionReady', publicReadout(record, state));
      return;
    }
    this._emitProgress(record);
  },

  _onSignalInvestigated(payload) {
    if (payload.sourceKind !== 'salvage' && payload.sourceKind !== 'distress') return null;
    const state = this.state;
    const own = ensureState(state);
    let wreck = payload.entityId != null && state.entities && state.entities.get && state.entities.get(payload.entityId);
    if (payload.sourceKind === 'salvage' && payload.sourceId != null && payload.sourceId !== wreck?.id && wreck?.data?.salvagePointId != null
      && String(payload.sourceId) !== String(wreck.data.salvagePointId)) wreck = null;
    const pointId = sourcePointId(payload, wreck);
    const id = recoveryIdFor(pointId);
    if (own.outcomes[id]) {
      this._emit('recovery:receipt', receiptClone(own.outcomes[id]));
      return own.records[id] || null;
    }
    let record = own.records[id];
    if (!record) {
      record = {
        id,
        salvagePointId: pointId,
        signalId: payload.signalId || null,
        sourceKind: payload.sourceKind,
        sectorId: payload.sectorId || state.world && state.world.currentSectorId,
        entityId: wreck && wreck.id || null,
        pos: positionOf(payload.pos || wreck && wreck.pos),
        classification: payload.classification || (payload.sourceKind === 'distress' ? 'DISTRESS SIGNAL' : 'DERELICT SALVAGE'),
        phase: 'awaiting_scan',
        scanned: false,
        condition: null,
        conditionLabel: null,
        hasSurvivor: false,
        poweredSurprise: null,
        defenseTriggered: false,
        hazard: null,
        hazardDueAt: null,
        hazardResolution: null,
        legalStatus: null,
        claimantFactionId: null,
        ownership: null,
        stabilizeProgress_s: 0,
        stabilizationMode: null,
        retryReason: null,
        recoveredCargo: {},
        rewardGranted: false,
        createdAt: Number(state.simTime) || 0,
      };
      own.records[id] = record;
    }
    own.activeId = id;
    this._claimSalvagePoint(record);
    // A signal raised on pocket furniture (the debris ring is wreck-like to the
    // scanner) names the point, not the carrier: refuse it as the body and let
    // _materialize walk to the host instead of stamping the pocket piece.
    if (wreck && (!isRecoveryHostBody(wreck)
      || (wreck.data?.recoveryEncounterId != null && !wreckMatchesRecord(wreck, record)))) wreck = null;
    wreck = wreck || this._materialize(record);
    if (wreck) {
      record.entityId = wreck.id;
      record.pos = positionOf(wreck.pos);
      this._applyRecordToWreck(record, wreck);
    }
    this._emit('recovery:started', publicReadout(record, state));
    return record;
  },

  _onScanPulse() {
    const state = this.state;
    const own = ensureState(state);
    const record = own.activeId && own.records[own.activeId];
    if (!record || record.phase !== 'awaiting_scan' || record.sectorId !== state.world?.currentSectorId) return false;
    const wreck = this._wreck(record);
    const player = state.entities && state.entities.get && state.entities.get(state.playerId);
    if (!wreck || !player || distance(player.pos, wreck.pos) > SCAN_RANGE_WU) return false;
    Object.assign(record, classifyRecord(state, record, wreck));
    record.scanned = true;
    record.scannedAt = Number(state.simTime) || 0;
    record.phase = record.hazard ? 'hazard' : 'stabilizing';
    if (record.hazard) this._armHazard(record, wreck);
    else if (record.poweredSurprise === 'defense_drone') this._triggerDefense(record, wreck);
    this._applyRecordToWreck(record, wreck);
    this._emit('recovery:identified', publicReadout(record, state));
    return true;
  },

  _onSectorExit(payload) {
    const own = ensureState(this.state);
    const record = own.activeId && own.records[own.activeId];
    if (!isLungOfCharonRecord(record) || own.outcomes[record.id]) return false;
    if (String(payload.sectorId || '') !== record.sectorId) return false;
    // Continuous membership handoffs do not mean the player left the operation. Likewise,
    // recovery respawn calls world.enterSector while combat's durable defeat receipt is still
    // present; that transition must keep the Lung resumable instead of filing an abandonment.
    if (payload.continuous || payload.noTeleport) return false;
    if (this.state.combat && this.state.combat.lastPlayerDefeat) return false;
    return this._complete(record, 'abandoned', {
      failure: 'sector_exit',
      credits: 0,
      repDelta: 0,
      cargo: {},
    });
  },

  _triggerDefense(record, wreck) {
    if (record.defenseTriggered) return false;
    record.defenseTriggered = true;
    this._emit('spawn:request', {
      entityType: 'pirate',
      enemyTypeId: 'wasp_swarmer',
      sectorId: record.sectorId,
      position: positionOf(wreck && wreck.pos || record.pos),
      count: 1,
      tags: ['derelict_defense', 'still_powered'],
      refId: record.id,
    });
    this._emit('recovery:defenseAwake', publicReadout(record, this.state));
    return true;
  },

  _armHazard(record, wreck) {
    // A restored record already owns its fuse deadline. Materializing a new body
    // must resume that hazard rather than granting another twelve seconds.
    if (!Number.isFinite(record.hazardDueAt)) {
      record.hazardDueAt = Number(this.state.simTime || 0) + HAZARD_WINDOW_S;
    }
    const actions = this.registry && this.registry.get && this.registry.get('salvageActions');
    if (wreck.data) wreck.data.unstableReactor = true;
    if (actions && typeof actions._annotate === 'function') actions._annotate(wreck);
    const unstable = wreck.data && wreck.data.unstableReactor;
    if (unstable && typeof unstable === 'object') unstable.dueAt = record.hazardDueAt;
    if (wreck.data) wreck.data.salvagePool = {};
  },

  _vent(payload) {
    const record = this._recordFromPayload(payload);
    if (!record || record.phase !== 'hazard' || !this._wreck(record)) return false;
    this._emit('salvage:ventReactor', { wreckId: record.entityId, targetId: record.entityId, recoveryId: record.id });
    return true;
  },

  _hazardCleared(payload, resolution) {
    const record = this._recordByEntity(payload.wreckId != null ? payload.wreckId : payload.targetId);
    if (!record || record.phase !== 'hazard') return false;
    record.hazardResolution = resolution;
    record.phase = 'stabilizing';
    record.stabilizeProgress_s = 0;
    const wreck = this._wreck(record);
    if (wreck && wreck.data) wreck.data.salvagePool = {};
    this._emit('recovery:hazardCleared', publicReadout(record, this.state));
    return true;
  },

  _hazardBurst(payload) {
    const record = this._recordByEntity(payload.wreckId != null ? payload.wreckId : payload.targetId);
    if (!record || record.phase !== 'hazard') return false;
    record.hazardResolution = 'burst';
    return this._complete(record, 'failed', { failure: 'reactor_burst', credits: 0, repDelta: 0, cargo: {} });
  },

  /**
   * INF-072: a distress call points at a real, expiring situation. The beam can strip a
   * tracked wreck outside the decision flow, and combat can destroy it outright — either
   * way the call must clear instead of marking an immortal position. A beam-stripped wreck
   * closes as a strip with no desk payout (the beam already paid in cargo); a destroyed
   * wreck closes as a wreck-destroyed failure. Both carry the last-known pos in the
   * receipt, and both settle once through _complete's outcome guard.
   */
  _onWreckSalvaged(payload) {
    const record = this._recordByEntity(payload && (payload.wreckId != null ? payload.wreckId : payload.targetId));
    if (!record || (this.state.recoveryEncounters && this.state.recoveryEncounters.outcomes[record.id])) return false;
    const loot = payload && payload.loot && typeof payload.loot === 'object' ? { ...payload.loot } : {};
    return this._complete(record, 'strip', { credits: 0, repDelta: 0, cargo: loot });
  },

  _onWreckGone(payload) {
    if (!payload || payload.id == null || payload.reason === 'save_restore') return false;
    // The sim removes the body before draining destruction events. A live
    // lookup can already have cleared its id, or the allocator can have reused
    // it. Resolve the retired wreck's own stamp before consulting a numeric id.
    const own = this.state.recoveryEncounters;
    if (!own) return false;
    const data = payload.entity?.data;
    const stamp = data?.recoveryEncounterId ?? (data?.salvagePointId != null
      ? recoveryIdFor(data.salvagePointId) : null);
    if (payload.entity && stamp == null) return false;
    const record = stamp != null ? own.records[stamp] : this._recordByEntity(payload.id);
    if (!record || own.outcomes[record.id] || (record.entityId != null && record.entityId !== payload.id)) return false;
    if (payload.entity && !wreckIdentityMatches(payload.entity, record)) return false;
    return this._complete(record, 'failed', { failure: 'wreck_destroyed', credits: 0, repDelta: 0, cargo: {} });
  },

  _choose(payload) {
    const record = this._recordFromPayload(payload);
    const choice = String(payload.choice || payload.optionId || '');
    if (!record || record.phase !== 'decision' || !CHOICE[choice]) return false;
    const committedChoice = committedRecoveryChoice(record);
    if (committedChoice && choice !== committedChoice) {
      // Cargo already removed belongs to the chosen outcome. A full-hold retry
      // cannot turn partial stripping into a rescue payout plus free components.
      record.retryReason = 'cargo_full';
      this._emit('recovery:retryAvailable', publicReadout(record, this.state));
      return false;
    }
    if (choice === 'rescue' && !record.hasSurvivor) {
      record.retryReason = 'no_life_signs';
      this._emit('recovery:retryAvailable', publicReadout(record, this.state));
      return false;
    }
    const plan = CHOICE[choice];
    record.rewardPlan = { choice, credits: plan.credits, rep: plan.rep, cargo: cloneMap(plan.cargo) };
    record.recoveredCargo = record.recoveredCargo || {};
    if (!this._recoverCargo(record)) {
      record.retryReason = 'cargo_full';
      this._emit('recovery:retryAvailable', publicReadout(record, this.state));
      return false;
    }
    record.retryReason = null;
    const repDelta = this._repDelta(record, choice, plan.rep);
    return this._complete(record, choice, {
      credits: plan.credits,
      repDelta,
      cargo: cloneMap(record.recoveredCargo),
      factionId: record.claimantFactionId || (choice === 'rescue' ? CONCORD_FACTION_ID : null),
    });
  },

  _recoverCargo(record) {
    const plan = record.rewardPlan && record.rewardPlan.cargo || {};
    const cargo = this.registry && this.registry.get && this.registry.get('cargo');
    if (!cargo || typeof cargo.addCargo !== 'function') return Object.keys(plan).length === 0;
    let complete = true;
    for (const [commodityId, requested] of Object.entries(plan)) {
      const have = Math.max(0, Math.floor(record.recoveredCargo[commodityId] || 0));
      const missing = Math.max(0, requested - have);
      if (!missing) continue;
      const added = Math.max(0, Math.floor(cargo.addCargo(commodityId, missing) || 0));
      record.recoveredCargo[commodityId] = have + added;
      if (record.recoveredCargo[commodityId] < requested) complete = false;
    }
    return complete;
  },

  _repDelta(record, choice, positive) {
    if (choice === 'rescue') return positive;
    if (choice === 'blackbox') return record.legalStatus === 'restricted' ? 2 : positive;
    if (choice === 'strip' && record.legalStatus === 'restricted') return -12;
    if (choice === 'strip' && record.legalStatus === 'claimed') return -7;
    return 0;
  },

  _complete(record, outcome, result) {
    const own = ensureState(this.state);
    if (!record || own.outcomes[record.id]) return false;
    const factionId = result.factionId || record.claimantFactionId || null;
    if (!record.rewardGranted) {
      if (result.credits > 0) this._emit('economy:grantCredits', { amount: result.credits, reason: `recovery:${outcome}`, recoveryId: record.id });
      if (factionId && result.repDelta) this._emit('faction:repDelta', { factionId, delta: result.repDelta, reason: `recovery:${outcome}`, recoveryId: record.id });
      record.rewardGranted = true;
    }
    record.phase = outcome === 'failed' ? 'failed' : 'completed';
    record.outcome = outcome;
    record.completedAt = Number(this.state.simTime) || 0;
    const receipt = {
      id: `recovery-receipt:${record.id}`,
      recoveryId: record.id,
      sectorId: record.sectorId,
      salvagePointId: record.salvagePointId,
      entityId: record.entityId,
      pos: positionOf(record.pos),
      outcome,
      failure: result.failure || null,
      condition: record.condition,
      ownership: record.ownership,
      legalStatus: record.legalStatus,
      factionId,
      credits: result.credits || 0,
      repDelta: result.repDelta || 0,
      cargo: cloneMap(result.cargo),
      completedAt: record.completedAt,
    };
    own.outcomes[record.id] = receipt;
    own.receipts.push(receipt);
    while (own.receipts.length > RECEIPT_CAP) own.receipts.shift();
    // A background wreck can be destroyed or beam-stripped after another signal
    // became active. Retire this call without hiding the player's current rescue.
    if (own.activeId === record.id) own.activeId = null;
    const wreck = this._wreck(record);
    if (wreck) this._applyRecordToWreck(record, wreck);
    this._emit('recovery:completed', receiptClone(receipt));
    this._emit('recovery:receipt', receiptClone(receipt));
    this._publishLungCase(record, receipt);
    return true;
  },

  _publishLungCase(record, receipt) {
    const artifact = lungCaseArtifact(record, receipt);
    if (!artifact) return false;
    const completedAt = Number(receipt && receipt.completedAt);
    this._emit('landmark:artifactRecovered', {
      sectorId: LUNG_OF_CHARON_CASE.sectorId,
      poiId: LUNG_OF_CHARON_CASE.salvagePointId,
      targetRef: LUNG_OF_CHARON_CASE.targetRef,
      signalId: record.signalId || null,
      artifact,
      returnedAt: Number.isFinite(completedAt) ? Math.max(0, completedAt) : Number(this.state.simTime) || 0,
    });
    return true;
  },

  _claimSalvagePoint(record) {
    const points = this.state.salvage && this.state.salvage.points;
    const point = Array.isArray(points) && points.find((row) => row && row.id === record.salvagePointId);
    if (!point) return null;
    point.offered = true;
    point.recoveryEncounterId = record.id;
    // Adopt the point's pin only while its occupant still carries this record's stamps:
    // a stale pin left by a recycled id names a foreign body, and overwriting the
    // record's binding with it would aim every later scan/choose at that hull.
    if (point.entityId != null) {
      const pinned = this.state.entities && this.state.entities.get
        ? this.state.entities.get(point.entityId) : null;
      if (wreckMatchesRecord(pinned, record)) record.entityId = pinned.id;
    }
    return point;
  },

  _rebindSector(sectorId) {
    // Sync lane (emit listener, salvage:placed): drain the chunked steps inline —
    // the census drive holds the same generator across its slices.
    for (const _ of this._rebindSectorSteps(sectorId)) { /* inline */ }
  },

  *_rebindSectorSteps(sectorId) {
    if (!sectorId) return;
    const own = ensureState(this.state);
    for (const record of Object.values(own.records)) {
      yield;
      if (!record || record.sectorId !== sectorId) continue;
      // Records retire mid-slice while this pass is suspended — claiming a salvage
      // point and materializing for a dead row leaves an orphan husk.
      if (record.id != null && own.records[record.id] !== record) continue;
      this._claimSalvagePoint(record);
      const wreck = this._materialize(record);
      if (wreck) this._applyRecordToWreck(record, wreck);
    }
  },

  _materialize(record) {
    let wreck = this._wreck(record);
    if (wreck) return wreck;
    wreck = entityForSalvagePoint(this.state, record.salvagePointId);
    if (wreckMatchesRecord(wreck, record)) {
      record.entityId = wreck.id;
      record.pos = positionOf(wreck.pos);
      return wreck;
    }
    const point = this._claimSalvagePoint(record);
    if (point && point.entityId != null) wreck = this.state.entities && this.state.entities.get && this.state.entities.get(point.entityId);
    if (wreckMatchesRecord(wreck, record)) {
      record.entityId = wreck.id;
      record.pos = positionOf(wreck.pos);
      return wreck;
    }
    if (record.sectorId !== (this.state.world && this.state.world.currentSectorId) || typeof this.helpers.spawnEntity !== 'function') return null;
    wreck = this.helpers.spawnEntity({
      type: 'wreck',
      pos: positionOf(record.pos),
      radius: 10,
      mass: 1800,
      hull: 1,
      hullMax: 1,
      // SFQ-B025: the named 1800-mass hulk is the body's own mass, not a density re-derive.
      physicsBody: { shape: 'capsule', mass: 1800 },
      data: {
        parentType: record.sourceKind === 'distress' ? 'communicator' : 'ship',
        proportions: WRECK_COLLIDER_PROPORTIONS,
        salvagePointId: record.salvagePointId,
        recoveryEncounterId: record.id,
        salvagePool: {},
        salvageTimeLeft: 0,
        scanLabel: record.scanned ? record.conditionLabel : 'Unidentified Derelict',
      },
    });
    if (wreck) record.entityId = wreck.id;
    return wreck;
  },

  _onEntitySpawned(entity) {
    // Spawn announcements are synchronous: salvage's Continue respawn announces
    // the host first, then the pocket core/debris/cradle, all sharing the
    // salvagePointId. Only the point host may be adopted — pocket bodies are
    // never stamped, pool-cleared or mislabeled as the recovery carrier.
    if (!isRecoveryHostBody(entity)) return;
    const data = entity && entity.data || {};
    const own = ensureState(this.state);
    const id = data.recoveryEncounterId;
    const record = id && own.records[id]
      || Object.values(own.records).find((candidate) => candidate
        && data.salvagePointId && String(candidate.salvagePointId) === String(data.salvagePointId));
    if (!wreckMatchesRecord(entity, record)) return;
    record.entityId = entity.id;
    this._applyRecordToWreck(record, entity);
  },

  _applyRecordToWreck(record, wreck) {
    const data = wreck.data || (wreck.data = {});
    data.recoveryEncounterId = record.id;
    data.salvagePointId = record.salvagePointId;
    data.recoveryPhase = record.phase;
    data.recoveryClosed = record.phase === 'completed' || record.phase === 'failed';
    data.salvagePool = {};
    data.salvageTimeLeft = 0;
    // Continue rebuilds physical bodies from the semantic sidecar. Reinstall the
    // live salvage reactor so the saved hazard can still be vented or detonate.
    if (record.phase === 'hazard' && (!data.unstableReactor || typeof data.unstableReactor !== 'object')) {
      this._armHazard(record, wreck);
    }
    if (record.phase === 'completed') data.scanLabel = `Recovered Derelict - ${String(record.outcome || 'closed').replace(/_/g, ' ')}`;
    else if (record.phase === 'failed') data.scanLabel = 'Burned Derelict - recovery closed';
    else data.scanLabel = record.scanned ? record.conditionLabel : 'Unidentified Derelict';
    const open = record.phase !== 'completed' && record.phase !== 'failed';
    if (open && data.latchRepair !== false) {
      data.derelictHelp = true;
      ensureRepairableHull(wreck);
    } else {
      data.derelictHelp = false;
    }
  },

  // One line per approach. Staying inside the hail span does not repeat it; leaving rearms it.
  _hailForRope(record, wreck, player) {
    if (!record || !wreck || !wreck.pos || !player || !player.pos) return;
    if (wreck.data && wreck.data.latchRepair === false) return;
    if (!this._ropeHailed) this._ropeHailed = new Set();
    const inRange = distance(player.pos, wreck.pos) <= CONTACT_HAIL_RANGE;
    if (!inRange) {
      this._ropeHailed.delete(record.id);
      return;
    }
    if (this._ropeHailed.has(record.id)) return;
    this._ropeHailed.add(record.id);
    this._emit('comms:popup', {
      id: `recovery-rope:${record.id}`,
      sender: 'Disabled hull',
      text: RECOVERY_ROPE_HAIL,
      category: 'warning',
    });
  },

  _recordFromPayload(payload) {
    const own = ensureState(this.state);
    const id = payload.recoveryId || payload.id || own.activeId;
    return id && own.records[id] || null;
  },

  _recordByEntity(entityId) {
    if (entityId == null) return null;
    const own = ensureState(this.state);
    // Entity ids recycle. Historical receipts keep their old body id, but must
    // never intercept destruction, salvage or hazard events for a later wreck.
    return Object.values(own.records).find((record) => record && record.entityId === entityId
      && !own.outcomes[record.id]) || null;
  },

  _wreck(record) {
    if (record?.entityId == null) return null;
    const body = this.state.entities?.get(record.entityId);
    if (wreckMatchesRecord(body, record)) return body;
    record.entityId = null;
    return null;
  },

  _emitProgress(record) {
    const progressBucket = Math.floor((record.stabilizeProgress_s || 0) * 5);
    const hazardBucket = record.phase === 'hazard' ? Math.ceil((record.hazardDueAt - Number(this.state.simTime || 0)) * 2) : null;
    const signature = `${record.phase}:${record.stabilizationMode || ''}:${progressBucket}:${hazardBucket}`;
    if (record._lastReadoutSignature === signature) return;
    record._lastReadoutSignature = signature;
    this._emit('recovery:readout', publicReadout(record, this.state));
  },

  _emit(event, payload) {
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit(event, payload);
  },

  serialize() {
    return cloneState(ensureState(this.state));
  },

  deserialize(data) {
    for (const _ of this.deserializeChunked(data)) { /* sync lane drains inline */ }
  },

  *deserializeChunked(data) {
    this.state.recoveryEncounters = normalizeState(data);
    const own = ensureState(this.state);
    let i = 0;
    for (const record of Object.values(own.records)) {
      const receipt = record && own.outcomes[record.id];
      // Emits stay inside the slice — each publishes its own receipt per record.
      if (receipt) this._publishLungCase(record, receipt);
      if ((++i & 15) === 0) yield 'lung-cases';
    }
  },

  _drainListeners() {
    const offs = this._unsubs || [];
    this._unsubs = [];
    for (const unsub of offs) { try { unsub(); } catch (_) {} }
  },

  destroy() {
    this._drainListeners();
  },
};

export default recoveryEncounter;
