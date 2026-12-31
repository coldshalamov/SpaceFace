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

// Live turns feed these facts directly from the journal. Explicit tick and
// startup replies keep the full wire pack, decoded here by the same collector.
// Retirements and visual changes retain emission order. Each id's first birth
// determines rebuild order, its last birth determines generation and tick.
class LeanJournalFacts {
  constructor(lifecycle, scalars) {
    this.lifecycle = lifecycle;
    this.scalars = scalars;
    this.retired = this.visual = this.births = this.dead = null;
  }

  append(kind, id, tick, generation, type, revision) {
    if (kind === JOURNAL_KIND_SPAWN) {
      const births = this.births ??= new Map();
      let offset = births.get(id);
      if (offset === undefined) {
        offset = births.size * 2;
        births.set(id, offset);
      }
      this.scalars[offset] = tick;
      this.scalars[offset + 1] = generation;
      this.dead?.delete(id);
      return;
    }
    let column;
    if (kind === JOURNAL_KIND_DESTROY) {
      (this.dead ??= new Set()).add(id);
      column = this.retired ??= { lifecycleGeneration: this.lifecycle, ids: [], generations: [], types: [], ticks: [] };
    } else if (kind === JOURNAL_KIND_VISUAL) {
      column = this.visual ??= {
        lifecycleGeneration: this.lifecycle, ids: [], generations: [], visualRevisions: [], types: [], ticks: [],
      };
      column.visualRevisions.push(revision);
    } else return; // the render table already carries every transform
    column.ids.push(id);
    column.generations.push(generation);
    column.types.push(typeof type === 'string' ? type : '');
    column.ticks.push(tick);
  }
}

const NO_JOURNAL = Object.freeze({});
function leanJournalFacts(pack, lifecycle) {
  if (pack?.leanFacts) return pack.leanFacts;
  if (!pack || !Number.isSafeInteger(pack.count) || pack.count <= 0
      || !ArrayBuffer.isView(pack.scalars) || !ArrayBuffer.isView(pack.kinds)) return NO_JOURNAL;
  const facts = new LeanJournalFacts(lifecycle, []);
  const { scalars, kinds, typeIndex, typeTable } = pack;
  for (let i = 0; i < pack.count; i++) {
    const o = i * JOURNAL_SCALAR_STRIDE;
    facts.append(kinds[i], scalars[o + 2], scalars[o], scalars[o + 3], typeTable?.[typeIndex?.[i]], scalars[o + 17]);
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
export function writeLeanTurnRecords(producer, reply, {
  boundaries = null, durableSequence = 0, commandAck = 0, inlineHeader = null,
} = {}) {
  const firstSeq = producer.seq;
  const endTick = Number.isFinite(reply?.stateTick) ? reply.stateTick : (Number.isFinite(reply?.tick) ? reply.tick : 0);
  const lifecycle = Number.isSafeInteger(reply?.lifecycleGeneration) ? reply.lifecycleGeneration : 0;
  const pack = reply?.pack;
  const facts = leanJournalFacts(pack, lifecycle);
  if (durableSequence > 0) {
    const open = { sequence: durableSequence, phase: 'open' };
    if (inlineHeader) open.header = inlineHeader;
    producer.writeBusEvent(LEAN_RECORD.DURABLE, endTick, open);
  }
  if (reply?.journalFullRebuild === true) {
    const ids = [];
    const generations = [];
    for (const [id, birthOffset] of facts.births ?? []) {
      ids.push(id);
      generations.push(facts.scalars[birthOffset + 1]);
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
      if (facts.dead?.has(id)) { skippedSpawns++; continue; }
      const birthOffset = facts.births?.get(id);
      const hasBirth = birthOffset !== undefined;
      producer.writeRecord(EVENT_KIND.SPAWN, hasBirth ? facts.scalars[birthOffset] : endTick, leanPayload(info, {
        lg: lifecycle,
        ag: admissionGeneration,
        // null: no birth in this pack, so this refreshes the live body's info (the player after a
        // fit or hull change, a weapon pad whose offer changed); it is not a new life.
        jg: hasBirth ? facts.scalars[birthOffset + 1] : null,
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
  systemProfile: 'durable', collectProbe: 'durable', commandsProbe: 'durable',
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
  'systemProfile', 'collectProbe', 'commandsProbe', 'commandProbe',
]);
const LEAN_DETAIL_WORK = Object.freeze([
  'workMs', 'drainMs', 'stepsMs', 'tailMs', 'packMs', 'boundaryMs', 'stepsRequested', 'stepsExecuted',
  'domainShipBytes', 'domainMarketShipBytes', 'domainDiffMs', 'clockShedSteps',
]);

function isSaveEvent(event) {
  return typeof event?.t === 'string' && event.t.startsWith('save:');
}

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
  // Here, and only here, we know that no ordered list, probe, fold or changed
  // time effect needs structured clone. A count is safe to inline. Actual
  // input snapshots (like save data and RPCs) already populated msg above.
  if (!msg && reply?.clockDiagnostics?.periodic === true && !reply.journalFullRebuild
      && !(Array.isArray(reply.events) && reply.events.some(isSaveEvent))) {
    msg = { inlineSample: true };
  }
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
    // Keep all three turn boundaries, including their original sequence.
    // On a timing-only turn the ring owns every ordered scalar and the
    // posted clock/work report may arrive after this picture has drawn.
    const inlineHeader = message?.inlineSample ? {
      sequence: message.sequence, lifecycleGeneration: message.lifecycleGeneration,
      tick: message.tick, stateTick: message.stateTick, simTime: message.simTime, clockAccumulator: message.clockAccumulator,
      commandSequence: message.commandSequence, inputPublishCount: message.inputPublishCount,
    } : null;
    const stamps = writeLeanTurnRecords(producer, reply, {
      boundaries, durableSequence: message?.sequence ?? 0, commandAck: memory.commandAck,
      inlineHeader,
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
  // Only the birth stamps are borrowed, until writeLeanTurnRecords encodes
  // them. The envelopes, retirement and visual arrays belong to this reply.
  const journalScratch = {
    scalars: new Float64Array(32),
    begin(count, lifecycle) {
      if (!count) return NO_JOURNAL;
      if (this.scalars.length < count * 2) this.scalars = new Float64Array(Math.max(count * 2, this.scalars.length * 2));
      return new LeanJournalFacts(lifecycle, this.scalars);
    },
  };
  return { publish, boundaries, stats, producer, journalScratch };
}

export { LEAN_DURABLE_KIND };
