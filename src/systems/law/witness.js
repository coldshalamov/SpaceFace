// Witness reports (RC-CHASE): civilian testimony queued on a carrier, rebind-verified,
// and filed at a lawful berth. Moved out of lawSecurity.js (STRUCT-SPLIT-LAW); bodies are
// the host methods verbatim with this. -> owner.; lawSecurity.js keeps one-line delegates.
// Shared host helpers stay in lawSecurity.js and are imported back from it. Emits route
// through emitWitness below — the host _emit body's exact guard and dispatch, named so
// the event census scanners can see the sites (owner._emit was invisible to them).
import { occupantGenerationOf } from '../../core/entity.js';
import { hash32 } from '../../core/rng.js';
import { counted } from '../../core/numberFormat.js';
import { forEachLivingWorldActor } from '../../world/livingWorldViews.js';
import {
  currentSectorId,
  ensureState,
  entityById,
  eventEntityId,
  lawfulBerthNear,
  incidentOccupant,
  pricedCargoCr,
  readReportedIncident,
  restitutionPerson,
  restitutionRecovery,
  storeReportedIncident,
  WITNESS_REPORT_BERTH_WU,
  WITNESS_REPORT_CAP,
  WITNESS_REPORT_REBIND_TICKS,
} from '../lawSecurity.js';

// The host _emit relay, verbatim: guarded bus emit, nothing else.
function emitWitness(owner, event, payload) {
  if (owner.bus && typeof owner.bus.emit === 'function') owner.bus.emit(event, payload);
}

export function queueWitnessReport(owner, state, spec) {
  const own = ensureState(state);
  if (!own.witnessReports || typeof own.witnessReports !== 'object' || Array.isArray(own.witnessReports)) {
    own.witnessReports = {};
  }
  const reportId = typeof spec.reportId === 'string' ? spec.reportId : String(spec.reportId || '');
  if (!reportId) return 'invalid';
  if (own.witnessReports[reportId]) return 'duplicate';
  if (Object.keys(own.witnessReports).length >= WITNESS_REPORT_CAP) return 'full';
  const civilians = Array.isArray(spec.civilians) ? spec.civilians : [];
  let carrierRow = null;
  let carrier = null;
  for (const row of civilians) {
    const candidate = entityById(state, row && row.entityId);
    if (candidate && candidate.alive !== false && candidate.pos) { carrierRow = row; carrier = candidate; break; }
  }
  if (!carrierRow || !carrier) return 'no_carrier';
  const jurisdiction = spec.jurisdiction && typeof spec.jurisdiction === 'object' ? spec.jurisdiction : null;
  const causality = spec.causality && typeof spec.causality === 'object' ? spec.causality : {};
  const queuedTick = Number.isInteger(state.tick) && state.tick >= 0 ? state.tick : 0;
  const pendingPerson = spec.victim ? restitutionPerson(spec.victim.data) : null;
  const pendingCr = spec.victim ? pricedCargoCr(spec.victim.data) : 0;
  const report = {
    reportId,
    kind: spec.kind || null,
    victimEntityId: spec.payloadVictimEntityId != null ? spec.payloadVictimEntityId : (spec.victim && spec.victim.id != null ? spec.victim.id : null),
    victimStableId: spec.victimStableId || null,
    victimClass: spec.payloadVictimClass || (spec.victim && spec.victim.data && spec.victim.data.victimClass) || null,
    factionId: (jurisdiction && jurisdiction.factionId)
      || spec.victimFactionId
      || (spec.victim && spec.victim.factionId)
      || null,
    stationId: jurisdiction ? jurisdiction.stationId : null,
    sectorId: currentSectorId(state),
    killCause: causality.cause || null,
    sustainedAssault: spec.sustainedAssault === true,
    harmEvents: spec.collisionKill ? spec.harmEvents : null,
    pos: spec.pos && Number.isFinite(spec.pos.x) && Number.isFinite(spec.pos.z)
      ? { x: spec.pos.x, z: spec.pos.z }
      : null,
    causalTick: Number.isInteger(spec.causalTick) && spec.causalTick >= 0 ? spec.causalTick : queuedTick,
    queuedTick,
    carrierStableId: String(carrierRow.stableId),
    carrierEntityId: carrier.id,
    carrierGeneration: occupantGenerationOf(carrier),
    rebindDeadlineTick: null,
    witnessStableIds: Array.isArray(spec.witnessStableIds) && spec.witnessStableIds.length > 0
      ? spec.witnessStableIds.slice()
      : [String(carrierRow.stableId)],
    ...(pendingPerson && pendingCr > 0 ? {
      forPerson: pendingPerson,
      restitutionCr: pendingCr,
      recovery: restitutionRecovery(spec.victim, state),
    } : {}),
  };
  own.witnessReports[reportId] = report;
  owner._witnessCarrierBindings.set(reportId, {
    entityId: carrier.id,
    generation: report.carrierGeneration,
    stableId: report.carrierStableId,
  });
  emitWitness(owner, 'law:witnessReportQueued', {
    reportId,
    carrierStableId: report.carrierStableId,
    carrierEntityId: carrier.id,
    victimStableId: report.victimStableId,
    kind: report.kind,
    stationId: report.stationId,
  });
  return 'queued';
}

export function resolveWitnessCarrier(owner, state, report) {
  const binding = owner._witnessCarrierBindings.get(report.reportId);
  if (binding) {
    const bound = incidentOccupant(state, binding.entityId, binding.generation);
    if (bound && bound.alive !== false) return bound;
    owner._witnessCarrierBindings.delete(report.reportId);
  }
  // Rebind by durable id — the live id is session-scoped, the world record is not.
  let rebound = null;
  forEachLivingWorldActor(state, (entity) => {
    if (rebound || !entity || entity.alive === false || !entity.pos) return;
    const stableId = entity.data && (entity.data.worldRecordId || entity.data.stationId);
    if (stableId != null && String(stableId) === report.carrierStableId) rebound = entity;
  });
  if (rebound) {
    owner._witnessCarrierBindings.set(report.reportId, {
      entityId: rebound.id,
      generation: occupantGenerationOf(rebound),
      stableId: report.carrierStableId,
    });
    report.rebindDeadlineTick = null;
    return rebound;
  }
  // Absence is not proof of death — a despawned carrier may rematerialize. Bound the wait:
  // an unresolved carrier past the rebind window is counted conclusively lost.
  if (!Number.isInteger(report.rebindDeadlineTick)) {
    report.rebindDeadlineTick = (state.tick | 0) + WITNESS_REPORT_REBIND_TICKS;
    return null;
  }
  if ((state.tick | 0) > report.rebindDeadlineTick) return 'lost';
  return null;
}

export function updateWitnessReports(owner, state) {
  const own = ensureState(state);
  const reports = own.witnessReports;
  if (!reports || typeof reports !== 'object') return;
  // Scratch snapshot, not Object.keys: the set of keys is captured up front (identical
  // visit semantics — later deletions read as undefined below, additions wait a tick) but
  // the array is reused instead of minted per invocation. Depth-keyed like
  // _noteWitnessCarrierKilled: _fileWitnessReport emits synchronously, and a listener that
  // pumps this system (a nested update) would otherwise clobber the outer snapshot.
  const scratches = owner._witnessReportKeyScratches || (owner._witnessReportKeyScratches = []);
  const depth = owner._witnessReportKeyDepth | 0;
  const reportIds = scratches[depth] || (scratches[depth] = []);
  owner._witnessReportKeyDepth = depth + 1;
  try {
    reportIds.length = 0;
    for (const reportId in reports) reportIds.push(reportId);
    for (let i = 0; i < reportIds.length; i++) {
      const reportId = reportIds[i];
      const report = reports[reportId];
      if (!report || typeof report !== 'object') { delete reports[reportId]; continue; }
      const carrier = owner._resolveWitnessCarrier(state, report);
      if (carrier === 'lost') {
        delete reports[reportId];
        owner._witnessCarrierBindings.delete(reportId);
        emitWitness(owner, 'law:witnessReportLost', {
          reportId,
          victimStableId: report.victimStableId,
          reason: 'carrier_unresolved',
        });
        continue;
      }
      if (!carrier || !carrier.pos) continue;
      const berth = lawfulBerthNear(state, carrier.pos, WITNESS_REPORT_BERTH_WU);
      if (berth) owner._fileWitnessReport(state, report, carrier, berth);
    }
  } finally {
    owner._witnessReportKeyDepth = depth;
  }
}

export function fileWitnessReport(owner, state, report, carrier, berth) {
  const own = ensureState(state);
  const reportId = report.reportId;
  const existing = readReportedIncident(state, reportId);
  delete own.witnessReports[reportId];
  owner._witnessCarrierBindings.delete(reportId);
  if (existing) {
    // Same reportId already priced (the direct path won the race, or a replayed event):
    // dedupe — emit the stored receipt, never charge twice.
    emitWitness(owner, 'law:reportIncidentReceipt', existing);
    return;
  }
  const causalTick = Number.isInteger(report.causalTick) && report.causalTick >= 0
    ? report.causalTick
    : (Number.isInteger(state.tick) && state.tick >= 0 ? state.tick : 0);
  const witnessStableIds = Array.isArray(report.witnessStableIds) ? report.witnessStableIds : [];
  const receipt = Object.freeze({
    accepted: true,
    incidentReceiptId: `law:kill:${hash32(reportId, report.kind, report.victimStableId, causalTick, 'courier').toString(36)}`,
    reportId,
    kind: report.kind || null,
    offenderStableId: 'player',
    offenderEntityId: state.playerId,
    payloadStableId: report.victimStableId,
    victimEntityId: report.victimEntityId != null ? report.victimEntityId : null,
    victimStableId: report.victimStableId,
    victimClass: report.victimClass || null,
    killCause: report.killCause || null,
    sustainedAssault: report.sustainedAssault === true,
    harmEvents: Number.isInteger(report.harmEvents) ? report.harmEvents : null,
    causalTick,
    stationId: (berth && berth.data && berth.data.stationId) || report.stationId || null,
    factionId: report.factionId || (berth && berth.factionId) || null,
    witnessCount: witnessStableIds.length,
    witnessStableIds: Object.freeze(witnessStableIds.slice()),
    validatedWitnessedTheft: false,
    validatedCrime: true,
    evidenceClass: 'courier',
    carrierStableId: report.carrierStableId,
    source: 'lawSecurity',
  });
  storeReportedIncident(state, receipt);
  owner._recordReceipt({
    incidentId: receipt.incidentReceiptId,
    cause: report.kind || 'lawful_kill',
    outcome: 'kill_validated',
    attackerId: state.playerId,
    targetId: report.victimEntityId,
    stationId: receipt.stationId,
    text: `KILL ADJUDICATED — courier testimony filed at ${receipt.stationId || 'a lawful berth'}; ${counted(witnessStableIds.length, 'witness', 'witnesses')} on record.`,
  });
  owner._noteStoredRestitution(report, reportId);
  emitWitness(owner, 'law:reportIncidentReceipt', receipt);
  owner._lawResponse('crime_validated', {
    kind: report.kind,
    incidentReceiptId: receipt.incidentReceiptId,
    victimEntityId: report.victimEntityId,
    victimStableId: report.victimStableId,
    victimClass: report.victimClass,
    killCause: report.killCause,
    stationId: receipt.stationId,
    witnessCount: witnessStableIds.length,
    evidenceClass: 'courier',
  });
  emitWitness(owner, 'law:killedAdjudicated', {
    outcome: 'charged',
    victimEntityId: report.victimEntityId,
    victimStableId: report.victimStableId,
    victimClass: report.victimClass || null,
    factionId: receipt.factionId,
    witnessed: true,
    witnessCount: witnessStableIds.length,
    witnessStableIds: witnessStableIds.slice(),
    evidenceClass: 'courier',
    cause: report.killCause || null,
    playerCaused: true,
    kind: report.kind || null,
    reportId,
    stationId: receipt.stationId,
    pos: report.pos ? { x: report.pos.x, z: report.pos.z } : null,
    tick: state.tick | 0,
  });
  emitWitness(owner, 'law:witnessReportFiled', {
    reportId,
    carrierStableId: report.carrierStableId,
    carrierEntityId: carrier && carrier.id != null ? carrier.id : null,
    victimStableId: report.victimStableId,
    stationId: receipt.stationId,
  });
}

export function noteWitnessCarrierKilled(owner, payload) {
  const state = owner.state;
  const own = state && state.lawSecurity;
  if (!own || !own.witnessReports || typeof own.witnessReports !== 'object') return;
  const id = eventEntityId(payload);
  if (id == null) return;
  const victim = entityById(state, id);
  // Scratch snapshot, not Object.keys — reports are deleted inside the loop, and the
  // snapshot preserves the capture-then-visit semantics per kill event without a mint.
  // Depth-keyed: a witnessReportLost listener can kill another entity, re-entering this
  // function mid-iteration — each depth needs its own array (as each call's mint gave).
  const scratches = owner._carrierKilledKeyScratches || (owner._carrierKilledKeyScratches = []);
  const depth = owner._carrierKilledKeyDepth | 0;
  const reportIds = scratches[depth] || (scratches[depth] = []);
  owner._carrierKilledKeyDepth = depth + 1;
  try {
    reportIds.length = 0;
    for (const reportId in own.witnessReports) reportIds.push(reportId);
    for (let i = 0; i < reportIds.length; i++) {
      const reportId = reportIds[i];
      const report = own.witnessReports[reportId];
      const binding = owner._witnessCarrierBindings.get(reportId);
      const boundId = binding ? binding.entityId : (report && report.carrierEntityId);
      if (boundId !== id) continue;
      // The killed entity's generation must still match the stamp — entity ids recycle.
      const generation = binding ? binding.generation : (report && report.carrierGeneration);
      if (victim && generation != null && occupantGenerationOf(victim) !== generation) continue;
      delete own.witnessReports[reportId];
      owner._witnessCarrierBindings.delete(reportId);
      emitWitness(owner, 'law:witnessReportLost', {
        reportId,
        victimStableId: report && report.victimStableId,
        carrierStableId: report && report.carrierStableId,
        reason: 'carrier_killed',
      });
    }
  } finally {
    owner._carrierKilledKeyDepth = depth;
  }
}

export function adoptWitnessReports(owner, own) {
  if (owner._witnessCarrierBindings) owner._witnessCarrierBindings.clear();
  const reports = own && own.witnessReports;
  if (!reports || typeof reports !== 'object') return;
  for (const reportId of Object.keys(reports)) {
    const report = reports[reportId];
    if (!report || typeof report !== 'object') continue;
    // Live ids are session hints only — the resolver re-verifies generation and falls back
    // to a stable-id scan before ever declaring a carrier lost.
    if (report.carrierEntityId != null) {
      owner._witnessCarrierBindings.set(reportId, {
        entityId: report.carrierEntityId,
        generation: report.carrierGeneration != null ? report.carrierGeneration : null,
        stableId: report.carrierStableId || null,
      });
    }
  }
}
