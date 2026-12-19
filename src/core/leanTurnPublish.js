// The lean turn's wire format, shared by the browser worker and the node worker harness.
//
// One projected clock reply becomes ordered event-ring records plus at most one durable message.
// The worker and in-process harness each own one publisher. Only the caller
// posts messages, so both paths use the same sequencing and spill rules.
import {
  killFactClaimId,
  leanPayload,
  LEAN_DURABLE_KIND,
  LEAN_RECORD,
} from './simGameplayFactChannel.js';
import { EVENT_KIND, HOT_KIND_FOR_EVENT } from './simEventRing.js';

const JOURNAL_KIND_SPAWN = 1;
const JOURNAL_KIND_DESTROY = 2;
const JOURNAL_KIND_VISUAL = 4;
const JOURNAL_SCALAR_STRIDE = 18;

// Journal facts one turn's pack carries for the lean reader: retirements in order, visual changes
// in order, the scalar offset of each id's last birth (journal generation at offset + 3, birth
// tick at offset, resolved from the same synchronous pack by the consumer), the rebuild roster,
// and ids whose last record is a retirement (their spawn info would resurrect a body the same
// turn already retired). TRANSFORM records are not carried: the render table holds every pose.
// Each family stays null until its first matching kind, so a spawn burst allocates no visual
// columns and a visual-only pack allocates no structural maps; Map.set keeps first-birth
// insertion order while the stored offset always names the last birth.
function journalTypeAt(typeTable, typeIndex, i) {
  const type = typeTable[typeIndex?.[i]];
  return typeof type === 'string' ? type : '';
}
const NO_JOURNAL = Object.freeze({ retired: null, visual: null, births: null, lastStructural: null });
function leanJournalFacts(pack, lifecycle = 0) {
  if (!pack || !Number.isSafeInteger(pack.count) || pack.count <= 0
      || !ArrayBuffer.isView(pack.scalars) || !ArrayBuffer.isView(pack.kinds)) return NO_JOURNAL;
  const facts = { retired: null, visual: null, births: null, lastStructural: null };
  const { scalars, kinds, typeIndex } = pack;
  const typeTable = Array.isArray(pack.typeTable) ? pack.typeTable : [];
  for (let i = 0; i < pack.count; i++) {
    const kind = kinds[i];
    if (kind === JOURNAL_KIND_VISUAL) {
      // Appearance changes (ship:appearanceChanged, snare cores, swarm-floor pad states, ...): the
      // legacy publisher stored visualRevision and marked the body VISUAL-dirty from these.
      const o = i * JOURNAL_SCALAR_STRIDE;
      const visual = (facts.visual ??= {
        lifecycleGeneration: lifecycle, ids: [], generations: [], visualRevisions: [], types: [], ticks: [],
      });
      visual.ids.push(scalars[o + 2]);
      visual.generations.push(scalars[o + 3]);
      visual.visualRevisions.push(scalars[o + 17]);
      visual.types.push(journalTypeAt(typeTable, typeIndex, i));
      visual.ticks.push(scalars[o]);
      continue;
    }
    if (kind !== JOURNAL_KIND_SPAWN && kind !== JOURNAL_KIND_DESTROY) continue;
    const o = i * JOURNAL_SCALAR_STRIDE;
    const id = scalars[o + 2];
    (facts.lastStructural ??= new Map()).set(id, kind);
    if (kind === JOURNAL_KIND_SPAWN) {
      // Offset zero (first row) is a valid birth; consumers test undefined, never truthiness.
      (facts.births ??= new Map()).set(id, o);
    } else {
      const retired = (facts.retired ??= {
        lifecycleGeneration: lifecycle, ids: [], generations: [], types: [], ticks: [],
      });
      retired.ids.push(id);
      retired.generations.push(scalars[o + 3]);
      retired.types.push(journalTypeAt(typeTable, typeIndex, i));
      retired.ticks.push(scalars[o]);
    }
  }
  return facts;
}

function leanEventEnvelope(ev) {
  let envelope = null;
  for (const key in ev) {
    if (key !== 't' && key !== 'p' && Object.hasOwn(ev, key)) {
      (envelope ??= {})[key] = ev[key];
    }
  }
  return envelope;
}

/**
 * Write one turn's records into the ring producer, in the order the legacy reply applied them on
 * main: durable 'open' marker (save bytes, input publishes), rebuild roster, retirements, spawns,
 * visual changes, weapon VFX, vitals, durable 'pre' marker, bus events, durable 'post' marker.
 * Pure of module state (the test seam). `boundaries` is the flat [pendingEventsLength, tick] list
 * noted after each step; events past the last boundary (or with none) carry the reply's end tick.
 * Returns { firstSeq, eventsSeq, endSeq, skippedSpawns }.
 */
export function writeLeanTurnRecords(producer, reply, { boundaries = null, durableSequence = 0, commandAck = 0 } = {}) {
  const firstSeq = producer.seq;
  const endTick = Number.isFinite(reply?.stateTick) ? reply.stateTick : (Number.isFinite(reply?.tick) ? reply.tick : 0);
  const lifecycle = Number.isSafeInteger(reply?.lifecycleGeneration) ? reply.lifecycleGeneration : 0;
  const pack = reply?.pack;
  const facts = leanJournalFacts(pack, lifecycle);
  // Birth offsets index this same synchronous pack (its columns are borrowed only until publish
  // has encoded them); generation is scalars[offset + 3], birth tick is scalars[offset].
  const packScalars = ArrayBuffer.isView(pack?.scalars) ? pack.scalars : null;
  if (durableSequence > 0) producer.writeBusEvent(LEAN_RECORD.DURABLE, endTick, { sequence: durableSequence, phase: 'open' });
  if (reply?.journalFullRebuild === true) {
    const ids = [];
    const generations = [];
    for (const [id, birthOffset] of facts.births ?? []) {
      ids.push(id);
      generations.push(packScalars ? packScalars[birthOffset + 3] : null);
    }
    producer.writeBusEvent(LEAN_RECORD.JOURNAL_REBUILD, endTick, {
      lifecycleGeneration: lifecycle,
      generation: Number.isSafeInteger(reply.journalRebuildGeneration) ? reply.journalRebuildGeneration : 0,
      ids, generations,
    });
  }
  if (facts.retired?.ids.length) {
    producer.writeBusEvent(LEAN_RECORD.RETIRED, endTick, facts.retired);
  }
  let skippedSpawns = 0;
  if (Array.isArray(reply?.spawnInfos)) {
    const admissionGeneration = Number.isSafeInteger(reply.admissionGeneration) ? reply.admissionGeneration : null;
    for (const info of reply.spawnInfos) {
      const id = info?.entityId;
      if (facts.lastStructural?.get(id) === JOURNAL_KIND_DESTROY) { skippedSpawns++; continue; }
      const birthOffset = facts.births?.get(id);
      const hasBirth = birthOffset !== undefined && packScalars !== null;
      producer.writeRecord(EVENT_KIND.SPAWN, hasBirth ? packScalars[birthOffset] : endTick, leanPayload(info, {
        lg: lifecycle,
        ag: admissionGeneration,
        // null: no birth in this pack, so this refreshes the live body's info (the player after a
        // fit or hull change, a weapon pad whose offer changed); it is not a new life.
        jg: hasBirth ? packScalars[birthOffset + 3] : null,
      }));
    }
  }
  if (facts.visual?.ids.length) {
    producer.writeBusEvent(LEAN_RECORD.VISUAL, endTick, facts.visual);
  }
  if (Array.isArray(reply?.weaponVfxProjectiles)) {
    producer.writeBusEvent(LEAN_RECORD.WEAPON_VFX, endTick, {
      rows: reply.weaponVfxProjectiles, simTime: Number.isFinite(reply.simTime) ? reply.simTime : null,
    });
  }
  if (Array.isArray(reply?.entityVitals)) {
    for (const row of reply.entityVitals) {
      producer.writeRecord(EVENT_KIND.VITALS, endTick, Array.isArray(row)
        ? leanPayload(row[1], null, row.length > 2
          ? { entityId: row[0], occupantGeneration: row[2] } : { entityId: row[0] })
        : leanPayload(row));
    }
  }
  if (durableSequence > 0) producer.writeBusEvent(LEAN_RECORD.DURABLE, endTick, { sequence: durableSequence, phase: 'pre' });
  const eventsSeq = producer.seq;
  const events = Array.isArray(reply?.events) ? reply.events : [];
  let boundary = 0;
  const marks = Array.isArray(boundaries) ? boundaries : [];
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (!ev || typeof ev.t !== 'string') continue;
    while (boundary < marks.length && i >= marks[boundary]) boundary += 2;
    const tick = boundary < marks.length ? marks[boundary + 1] : endTick;
    const envelope = leanEventEnvelope(ev);
    const p = ev.p;
    if (p !== null && typeof p === 'object' && Object.getPrototypeOf(p) === Object.prototype) {
      const hotKind = Object.hasOwn(HOT_KIND_FOR_EVENT, ev.t) ? HOT_KIND_FOR_EVENT[ev.t] : 0;
      let payload;
      if (hotKind === EVENT_KIND.KILL) {
        const claimId = killFactClaimId(lifecycle, p);
        payload = leanPayload(p, envelope, claimId != null ? { claimId } : null);
      } else {
        payload = leanPayload(p, envelope);
      }
      if (hotKind) producer.writeRecord(hotKind, tick, payload);
      else producer.writeBusEvent(ev.t, tick, payload);
    } else {
      // Not a plain object: wrapped, and always as a bus event so the type survives.
      producer.writeBusEvent(ev.t, tick, leanPayload(p, envelope));
    }
  }
  if (durableSequence > 0) producer.writeBusEvent(LEAN_RECORD.DURABLE, endTick, { sequence: durableSequence, phase: 'post' });
  else if (commandAck > 0) producer.writeRecord(EVENT_KIND.COMMAND_APPLIED, endTick,
    { sequence: commandAck, tick: endTick, lifecycleGeneration: lifecycle });
  return { firstSeq, eventsSeq, endSeq: producer.seq, skippedSpawns };
}

/**
 * Where every key of a projected clock reply goes under lean. 'ring': converted to ring records;
 * 'durable': copied onto the leanDurable message (lists only when non-empty, scalars always);
 * 'detail': on the durable message only on detail turns (~10 Hz); 'local': worker bookkeeping the
 * reader does not need (the journal range itself). The pack's SPAWN, DESTROY and VISUAL records go
 * to the ring (spawn records, lane:retired, lane:visual); its TRANSFORM records are the poses the
 * render table carries. The worker test fails on any key missing here.
 */
export const LEAN_REPLY_CARRIERS = Object.freeze({
  pack: 'ring', spawnInfos: 'ring', admissionGeneration: 'ring', entityVitals: 'ring', events: 'ring',
  weaponVfxProjectiles: 'ring', journalFullRebuild: 'ring', journalRebuildGeneration: 'ring',
  domainUpdates: 'durable', auxUpserts: 'durable', auxRemovals: 'durable',
  timeEffectsSnapshot: 'durable', settingsAcks: 'durable', rpcAcks: 'durable', spawnAcks: 'durable',
  commandAcks: 'durable', inputPublishes: 'durable', inputPublishCount: 'durable', warmStubs: 'durable',
  commandSequence: 'durable', lifecycleGeneration: 'durable', tick: 'durable', stateTick: 'durable',
  simTime: 'durable', clockAccumulator: 'durable', foldsApplied: 'durable',
  systemProfile: 'durable', collectProbe: 'durable', domainProbe: 'durable', commandsProbe: 'durable',
  commandProbe: 'durable',
  clockDiagnostics: 'detail', workMs: 'detail', drainMs: 'detail', stepsMs: 'detail', tailMs: 'detail',
  packMs: 'detail', boundaryMs: 'detail', stepsRequested: 'detail', stepsExecuted: 'detail',
  domainShipBytes: 'detail', domainMarketShipBytes: 'detail', domainDiffMs: 'detail', clockShedSteps: 'detail',
  kind: 'local', seq: 'local', clockSequence: 'local', arrivalNs: 'local', sendNs: 'local',
  completedTick: 'local', completedTickCount: 'local', completedFullRebuildCount: 'local',
  journalFullRebuildStart: 'local', journalStart: 'local', journalEnd: 'local', journalValid: 'local',
});

const LEAN_DURABLE_LISTS = Object.freeze([
  'domainUpdates', 'auxUpserts', 'auxRemovals', 'settingsAcks', 'rpcAcks', 'spawnAcks',
  'commandAcks', 'inputPublishes', 'warmStubs',
]);
const LEAN_DURABLE_PROBES = Object.freeze([
  'systemProfile', 'collectProbe', 'domainProbe', 'commandsProbe', 'commandProbe',
]);
const LEAN_DETAIL_WORK = Object.freeze([
  'workMs', 'drainMs', 'stepsMs', 'tailMs', 'packMs', 'boundaryMs', 'stepsRequested', 'stepsExecuted',
  'domainShipBytes', 'domainMarketShipBytes', 'domainDiffMs', 'clockShedSteps',
]);

/**
 * The turn's durable message, or null when it has nothing the reader does not already hold.
 * `memory` carries the previous command and snapshot revision. A command
 * acknowledged outside a durable message must be written with the turn's records.
 */
export function buildLeanDurable(reply, { detail = false, memory = {} } = {}) {
  const lifecycleGeneration = Number.isSafeInteger(reply?.lifecycleGeneration) ? reply.lifecycleGeneration : 0;
  const commandSequence = Number.isSafeInteger(reply?.commandSequence) ? reply.commandSequence : 0;
  let msg = null;
  for (const key of LEAN_DURABLE_LISTS) {
    const list = reply?.[key];
    if (Array.isArray(list) && list.length) (msg ??= {})[key] = list;
  }
  for (const key of LEAN_DURABLE_PROBES) {
    if (reply?.[key] != null) (msg ??= {})[key] = reply[key];
  }
  if (Number.isSafeInteger(reply?.foldsApplied) && reply.foldsApplied > 0) (msg ??= {}).foldsApplied = reply.foldsApplied;
  if (reply?.timeEffectsSnapshot !== undefined) {
    const snap = reply.timeEffectsSnapshot;
    // Null is a first-class clear. An unversioned snapshot must always travel.
    const revisioned = snap === null ||
      (Number.isSafeInteger(snap?.generation) && Number.isSafeInteger(snap?.revision));
    const generation = snap?.generation ?? null;
    const revision = snap?.revision ?? null;
    if (!revisioned || memory.timeEffectsLifecycle !== lifecycleGeneration
        || memory.timeEffectsGeneration !== generation || memory.timeEffectsRevision !== revision) {
      (msg ??= {}).timeEffectsSnapshot = snap;
      memory.timeEffectsLifecycle = revisioned ? lifecycleGeneration : undefined;
      memory.timeEffectsGeneration = generation;
      memory.timeEffectsRevision = revision;
    }
  }
  // A hand-only turn needs no durable envelope or marker triplet. Its fixed
  // acknowledgement follows the turn's events on the same ordered ring.
  memory.commandAck = !msg && !detail && commandSequence !== memory.commandSequence ? commandSequence : 0;
  memory.commandSequence = commandSequence;
  if (!msg && !detail) return null;
  msg ??= {};
  msg.kind = LEAN_DURABLE_KIND;
  msg.sequence = 0;
  msg.lifecycleGeneration = lifecycleGeneration;
  msg.tick = reply?.tick;
  msg.stateTick = reply?.stateTick;
  msg.simTime = reply?.simTime;
  msg.clockAccumulator = reply?.clockAccumulator;
  msg.commandSequence = commandSequence;
  if (Number.isSafeInteger(reply?.inputPublishCount) && reply.inputPublishCount > 0) {
    msg.inputPublishCount = reply.inputPublishCount;
  }
  if (detail) {
    if (reply?.clockDiagnostics) msg.clockDiagnostics = reply.clockDiagnostics;
    const work = {};
    for (const key of LEAN_DETAIL_WORK) if (reply?.[key] !== undefined) work[key] = reply[key];
    work.journalRecords = Number.isSafeInteger(reply?.pack?.count) ? reply.pack.count : 0;
    work.entityVitals = Array.isArray(reply?.entityVitals) ? reply.entityVitals.length : 0;
    work.events = Array.isArray(reply?.events) ? reply.events.length : 0;
    msg.work = work;
  }
  return msg;
}

// One encoder for the browser worker and the in-process adapter. Spill-only
// turns use sequence zero and never consume a durable marker number.
export function createLeanTurnPublisher(producer) {
  const boundaries = [];
  const memory = { commandSequence: -1 };
  const stats = { turns: 0, records: 0, durableSequence: 0, skippedRetiredSpawns: 0 };
  let inputCount = 0;
  function publish(reply, detail) {
    if (Number.isSafeInteger(reply.inputPublishCount)) inputCount += reply.inputPublishCount;
    let message = buildLeanDurable(reply, { detail, memory });
    if (message) {
      message.sequence = ++stats.durableSequence;
      if (inputCount > 0) message.inputPublishCount = inputCount;
      inputCount = 0;
    }
    const stamps = writeLeanTurnRecords(producer, reply, {
      boundaries, durableSequence: message?.sequence ?? 0, commandAck: memory.commandAck,
    });
    boundaries.length = 0;
    stats.turns++;
    stats.records += stamps.endSeq - stamps.firstSeq;
    stats.skippedRetiredSpawns += stamps.skippedSpawns;
    const spill = producer.takeSpill();
    if (!message && !spill) return null;
    message ??= { kind: LEAN_DURABLE_KIND, sequence: 0,
      lifecycleGeneration: Number.isSafeInteger(reply.lifecycleGeneration) ? reply.lifecycleGeneration : 0,
      tick: reply.tick, stateTick: reply.stateTick, simTime: reply.simTime };
    message.ringEpoch = producer.epoch;
    message.ringSeqStart = stamps.firstSeq;
    message.ringSeqEvents = stamps.eventsSeq;
    message.ringSeqEnd = stamps.endSeq;
    if (spill) message.spill = spill;
    return message;
  }
  // Projection borrows these columns only until publish has encoded pack.count
  // rows. Neither the durable message nor a delayed spill retains their views.
  return { publish, boundaries, stats, producer, journalScratch: {} };
}

export { LEAN_DURABLE_KIND };
