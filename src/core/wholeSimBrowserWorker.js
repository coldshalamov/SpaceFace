// S1 Phase-B stage 8 — browser Worker adapter for the whole-sim host.
//
// Twin of scripts/lib/wholeSimWorker.mjs on the DedicatedWorker transport:
// self.onmessage serializes every directive on the same promise chain (a reload
// await inside tick N still finishes before tick N+1 applies input), stamps
// sendNs just before postMessage, and transfers the pack columns. Reply
// envelope shapes are byte-identical to the node adapter's — ready/tickDone/
// done/bye/error plus 'boot'.
//
// SAB: the arena descriptor rides the init directive (sabArena). Without
// COOP/COEP headers crossOriginIsolated is false and SharedArrayBuffer is
// undefined — the host's bindSabJournalArena degrades to the transfer channel
// on its own, so no guard is needed here beyond the same SAB-transfer skip the
// node adapter does.
//
// SAB envelope (arena layout v2): once init binds the arena, the worker arms
// the shared cmd/reply cell rings — the main lane stops postMessage-ing
// directives and the worker parks on Atomics.wait instead of the message port.
// tickDone replies write through the reply ring (pack columns ride a SAB
// descriptor or the cell's binary tail); rare kinds (ready/done/bye/error)
// keep postMessage. The single producer preserves FIFO either way, and a
// directive that cannot fit a cell posts 'error' through the port — the lane
// fails rather than splitting channels mid-stream.

import {
  createSimHost,
  bindSabJournalArena,
  sabFreePackSlot,
} from '../runtime/laneSimulationService.js';
import { nowNs } from '../../scripts/lib/simRealm.mjs';
import { loadModelTruthCensus, installModelTruthCensusBytes } from '../data/modelTruth.js';
import { rehearseSimWorkload } from '../../scripts/lib/simRehearsal.mjs';
import { resetCrucibleMetaForTests as resetCrucibleRuntime } from '../systems/survivalRecords.js';
import { createPoseTableWriter } from './simPoseTable.js';
import {
  createGameplayFactWriter, killFactClaimId, leanPayload, LEAN_DURABLE_KIND, LEAN_RECORD,
} from './simGameplayFactChannel.js';
import { createRenderTableWriter, TRANSPORT_LEAN_DEFAULT } from './renderTable.js';
import { SimEventRingProducer, EVENT_KIND, HOT_KIND_FOR_EVENT } from './simEventRing.js';
import { leanEnabled, setRenderPathFromInit } from '../runtime/renderPath.js';
import {
  COMBAT_DRAW_PACKET_SCHEMA,
  createCombatDrawPacketWriter,
  createSharedCombatDrawPacket,
} from '../runtime/combatDrawPacket.js';
import {
  postCombatPictureTransfer, rejectCombatPictureSource, stageCombatPictureSource,
} from '../runtime/combatPicturePublisher.js';
import { createProjectileDrawWriter } from '../runtime/projectileDrawFrames.js';
import { SWARM_RULESET } from '../data/swarmMode.js';
import { planSwarmTerrainStock } from '../systems/swarmArena.js';
import { createRepresentativeCombatActorWriter } from '../runtime/representativeCombatActors.js';
import { createAdventurePlacePictureCollector } from '../runtime/adventurePlacePicture.js';
import { createAdventureFieldPictureCollector } from '../runtime/adventureFieldPicture.js';
import { createAdventureFarPictureCollector } from '../runtime/adventureFarPicture.js';
import { createCombatLineAcquisitionWriter } from '../runtime/combatLineFrames.js';
import {
  stampCapturedImpactCue,
  createRequiredCombatOutcomeProducer,
  isRequiredCombatOutcome,
} from '../runtime/requiredCombatOutcomes.js';
import { ACTIVE_COMBAT_BEAM_CAPACITY } from '../runtime/combatBeamFrames.js';
import { writeCommittedCombatFrame } from '../runtime/committedCombatFrame.js';
import {
  bindSabEnvelopeChannel,
  encodeReplyForSab,
  sabEnvelopeDrain,
  sabEnvelopePostReply,
  sabEnvelopeReplyHasCapacity,
  sabEnvelopeTryPostReply,
  sabEnvelopeWaitCommand,
  SAB_CMD_SEQ_INDEX,
  SAB_ENV_KIND,
  SAB_REPLY_FREE_INDEX,
  SAB_REPLY_SEQ_INDEX,
  SAB_STRUCTURED_CODEC,
} from '../../scripts/lib/simSabEnvelope.mjs';

// Shared pose table writer (simPoseTable.js). Bound on a worker-local init; every fixed step
// publishes the poses latest-wins so the picture never waits on the reply journal or its ACKs.
let poseWriter = null;
let posePort = null;
let gameplayFactWriter = null;
let poseTransferSequence = 0;
let poseTransferInFlight = 0;
let poseTransferRetry = null;
let poseTransferPostFailures = 0;
function writePoseTable(state, journal) {
  if (!poseWriter || localClock.stopped) return;
  poseWriter.write(state, journal, {
    lifecycleGeneration: localClock.lifecycleGeneration,
    appliedCommandSequence: localClock.appliedCommandSequence,
    steps: localClock.stepCount,
    replySequence: localClock.replySequence,
    unacked: localClock.unackedSequences.length,
    // 1 + durable rows when a reply is being retained (not yet published), 0 otherwise.
    retained: localClock.latestReply ? 1 + (localClock.durableCount | 0) : 0,
    omitPose: combatOmitPoseFor(state),
  });
}
// Bodies the committed combat packet already carries this tick (it keeps drawing them).
function combatOmitPoseFor(state) {
  return combatPoseState === state && combatPoseTick === state.tick
    && combatDrawAdmission === requestedDrawAdmission ? appendCombatActorRows?.coversPose : null;
}
function postPoseTableTransfer() {
  if (!poseWriter || poseWriter.shared || localClock.stopped || poseTransferInFlight) return;
  const buffer = poseWriter.takeTransfer() ?? poseTransferRetry;
  if (!buffer) return;
  const sequence = ++poseTransferSequence;
  try {
    (posePort || self).postMessage({ kind: 'poseTable', sequence, buffer }, [buffer]);
    poseTransferInFlight = sequence;
    poseTransferRetry = null;
  } catch {
    poseTransferPostFailures++;
    poseTransferRetry = buffer.byteLength ? buffer : null;
    if (poseTransferRetry) scheduleWireRetry();
  }
}

function releasePoseTableTransfer(msg) {
  if (msg.kind !== 'poseTableAck' || msg.sequence !== poseTransferInFlight) return;
  poseTransferInFlight = 0;
  postPoseTableTransfer();
}

// ---- Lean transport (TARGET.md 3-4, Track A step A3) ------------------------------------------
// The render table (renderTable.js) is written after every fixed step in BOTH modes whenever the
// init message carries a table descriptor: one feed for the renderer whatever the transport. It is
// read-only of sim state, latest wins, nobody replies.
//
// Under SF_RENDER_PATH=lean (the init's renderPath, setRenderPathFromInit) plus an event ring
// descriptor, the worker stops replying. Each turn's projected reply is fanned out instead:
// ordered records into the event ring (simEventRing.js), the rare ordered items onto the durable
// channel (one `leanDurable` message, never merged, never dropped). The wire contract is written
// out in simGameplayFactChannel.js. The worker's clock then runs free on its own fixed 60 Hz
// accumulator, at most LOCAL_MAX_STEPS catch-up steps per wake: no tick replies, no unacked
// window, no retained merged reply, no stale-ACK watchdog, no backpressure. It trims its own
// presentation journal once the ring holds what main needs from it (births, retirements and
// visual changes as records; poses live in the table). Pause, suspend and
// the hidden tab stay with the existing clock control messages. Legacy keeps its reply and ACK
// protocol byte for byte; its only addition is the table write.
let renderTableWriter = null;
let renderTableLifecycle = -1;
let renderTableJournal = null;
let renderTableOmit = null;
let renderTableLastEntity = null;
let renderTableLastGeneration = 0;

const lean = {
  enabled: false,
  producer: null,
  ringMode: null,
  initError: null,
  tableError: null,
  // Flat [pendingEventsLength, tick, ...] per executed step of the current turn: the tick each
  // queued event belongs to. Events are encoded only after projection (the ambient impact
  // reservoir rewrites queued events in place until then).
  boundaries: [],
  journalEnd: 0,
  ackedJournalEnd: 0,
  durableSequence: 0,
  durableQueue: [],
  lastCommandSequence: -1,
  lastTimeEffectsKey: null,
  pendingInputPublishCount: 0,
  turns: 0,
  records: 0,
  durablePosts: 0,
  durableRetries: 0,
  skippedRetiredSpawns: 0,
  tableWriteFailures: 0,
};

function renderTableGeneration(e) {
  const journal = renderTableJournal;
  if (!journal) return 0;
  return typeof journal.getActiveGenerationFor === 'function'
    ? journal.getActiveGenerationFor(e) : journal.getActiveGeneration(e.id);
}

// The journal's identity, the same filter the pose table applies (simPoseTable write()): a body
// is in the table when the journal presents this exact life, minus the combat packet's bodies.
function renderTableInclude(e) {
  const generation = renderTableGeneration(e);
  renderTableLastEntity = e;
  renderTableLastGeneration = generation;
  if (!(generation > 0)) return false;
  return !(renderTableOmit && e.occupantGeneration > 0 && renderTableOmit(e));
}

function renderTableGenerationOf(e) {
  return e === renderTableLastEntity ? renderTableLastGeneration : renderTableGeneration(e);
}

function writeRenderTable(state, journal) {
  if (!renderTableWriter || localClock.stopped || !state || !journal
    || typeof journal.getActiveGeneration !== 'function') return;
  if (renderTableLifecycle !== localClock.lifecycleGeneration) {
    renderTableWriter.reset();
    renderTableLifecycle = localClock.lifecycleGeneration;
  }
  renderTableJournal = journal;
  renderTableOmit = combatOmitPoseFor(state);
  try {
    renderTableWriter.writeTick(state, state.tick, state.simTime, localWallNowMs());
  } catch {
    lean.tableWriteFailures++;
  } finally {
    renderTableJournal = null;
    renderTableOmit = null;
    renderTableLastEntity = null;
  }
}

function onSimStep(state, journal) {
  try { writePoseTable(state, journal); } catch (_) { /* the picture feed never breaks a step */ }
  writeRenderTable(state, journal);
  if (lean.enabled) lean.boundaries.push(host.pendingEvents.length, state.tick);
}

/**
 * Save writes still owed by durable messages the reply path has not taken yet, in order. Empties
 * the queue: the caller carries them on its own message (bye, or the next init's ready).
 */
function takeQueuedLeanStorageOps() {
  if (!lean.durableQueue.length) return [];
  const queued = lean.durableQueue.flatMap((queuedMsg) => queuedMsg.storageOps || []);
  lean.durableQueue = [];
  return queued;
}

/**
 * Init: bind the table writer and, under lean, the ring producer. Returns the ready summary.
 * `result` is the ready message body: save writes a previous init's durable queue still owed are
 * prepended to its storageOps (main applies the ready's storageOps first), never dropped. (A
 * production host refuses a second init without a shutdown today; this keeps the writes if that
 * changes.)
 */
function configureLeanTransport(msg, result = null) {
  const carriedStorage = takeQueuedLeanStorageOps();
  if (carriedStorage.length && result) {
    result.storageOps = Array.isArray(result.storageOps) && result.storageOps.length
      ? carriedStorage.concat(result.storageOps) : carriedStorage;
  }
  // Every init sets the switch, an absent value included: renderPath.js is one module instance per
  // realm, so a lean value must not leak into a later legacy init.
  setRenderPathFromInit(msg.renderPath);
  renderTableWriter = null;
  renderTableLifecycle = localClock.lifecycleGeneration;
  lean.enabled = false;
  lean.producer = null;
  lean.ringMode = null;
  lean.initError = null;
  lean.tableError = null;
  lean.boundaries = [];
  lean.journalEnd = 0;
  lean.ackedJournalEnd = 0;
  lean.durableSequence = 0;
  lean.lastCommandSequence = -1;
  lean.lastTimeEffectsKey = null;
  lean.pendingInputPublishCount = 0;
  if (localClock.enabled && msg.renderTable) {
    try {
      renderTableWriter = createRenderTableWriter(msg.renderTable, {
        include: renderTableInclude, generationOf: renderTableGenerationOf,
      });
    } catch (error) {
      lean.tableError = error?.message || String(error);
    }
  }
  const ring = msg.eventRing;
  if (localClock.enabled && ring && leanEnabled(TRANSPORT_LEAN_DEFAULT)) {
    // A SharedArrayBuffer (or, for an in-page sim, the plain buffer itself) is the ring. A realm
    // that cannot share memory sends { spillOnly: true }: every record then rides the turn's spill.
    const spillOnly = ring === true || ring.spillOnly === true;
    const buffer = spillOnly ? null : (ring.buffer ?? ring);
    try {
      lean.producer = new SimEventRingProducer(buffer);
      lean.enabled = true;
      lean.ringMode = buffer ? 'ring' : 'spill';
    } catch (error) {
      lean.initError = error?.message || String(error);
    }
  }
  return {
    enabled: lean.enabled, ringMode: lean.ringMode, renderTable: renderTableWriter !== null,
    initError: lean.initError, tableError: lean.tableError,
  };
}

function leanDiagnostics() {
  return {
    enabled: lean.enabled,
    ringMode: lean.ringMode,
    turns: lean.turns,
    records: lean.records,
    durableSequence: lean.durableSequence,
    durablePosts: lean.durablePosts,
    durableQueued: lean.durableQueue.length,
    durableRetries: lean.durableRetries,
    skippedRetiredSpawns: lean.skippedRetiredSpawns,
    journalEnd: lean.journalEnd,
    ring: lean.producer ? lean.producer.diagnostics() : null,
    table: renderTableWriter ? renderTableWriter.getStats() : null,
    tableWriteFailures: lean.tableWriteFailures,
  };
}

// Journal facts one turn's pack carries for the lean reader: retirements in order, visual changes
// in order, the journal generation and tick of each id's last birth, the rebuild roster, and ids
// whose last record is a retirement (their spawn info would resurrect a body the same turn already
// retired). TRANSFORM records are not carried: the render table holds every pose.
const JOURNAL_KIND_SPAWN = 1;
const JOURNAL_KIND_DESTROY = 2;
const JOURNAL_KIND_VISUAL = 4;
function journalTypeAt(typeTable, typeIndex, i) {
  const type = typeTable[typeIndex?.[i]];
  return typeof type === 'string' ? type : '';
}
function leanJournalFacts(pack) {
  const facts = {
    retired: { ids: [], generations: [], types: [], ticks: [] },
    visual: { ids: [], generations: [], visualRevisions: [], types: [], ticks: [] },
    births: new Map(), // id -> [journalGeneration, tick]
    lastStructural: new Map(), // id -> JOURNAL_KIND_SPAWN | JOURNAL_KIND_DESTROY
  };
  if (!pack || !Number.isSafeInteger(pack.count) || pack.count <= 0
    || !ArrayBuffer.isView(pack.scalars) || !ArrayBuffer.isView(pack.kinds)) return facts;
  const { scalars, kinds, typeIndex } = pack;
  const typeTable = Array.isArray(pack.typeTable) ? pack.typeTable : [];
  for (let i = 0; i < pack.count; i++) {
    const kind = kinds[i];
    if (kind === JOURNAL_KIND_VISUAL) {
      // Appearance changes (ship:appearanceChanged, snare cores, swarm-floor pad states, ...): the
      // legacy publisher stored visualRevision and marked the body VISUAL-dirty from these.
      const o = i * LOCAL_JOURNAL_SCALAR_STRIDE;
      facts.visual.ids.push(scalars[o + 2]);
      facts.visual.generations.push(scalars[o + 3]);
      facts.visual.visualRevisions.push(scalars[o + 17]);
      facts.visual.types.push(journalTypeAt(typeTable, typeIndex, i));
      facts.visual.ticks.push(scalars[o]);
      continue;
    }
    if (kind !== JOURNAL_KIND_SPAWN && kind !== JOURNAL_KIND_DESTROY) continue;
    const o = i * LOCAL_JOURNAL_SCALAR_STRIDE;
    const id = scalars[o + 2];
    const generation = scalars[o + 3];
    facts.lastStructural.set(id, kind);
    if (kind === JOURNAL_KIND_SPAWN) {
      facts.births.set(id, [generation, scalars[o]]);
    } else {
      facts.retired.ids.push(id);
      facts.retired.generations.push(generation);
      facts.retired.types.push(journalTypeAt(typeTable, typeIndex, i));
      facts.retired.ticks.push(scalars[o]);
    }
  }
  return facts;
}

function leanEventEnvelope(ev) {
  const envelope = {};
  for (const key in ev) {
    if (key !== 't' && key !== 'p' && Object.hasOwn(ev, key)) envelope[key] = ev[key];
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
export function writeLeanTurnRecords(producer, reply, { boundaries = null, durableSequence = 0 } = {}) {
  const firstSeq = producer.seq;
  const endTick = Number.isFinite(reply?.stateTick) ? reply.stateTick : (Number.isFinite(reply?.tick) ? reply.tick : 0);
  const lifecycle = Number.isSafeInteger(reply?.lifecycleGeneration) ? reply.lifecycleGeneration : 0;
  const facts = leanJournalFacts(reply?.pack);
  if (durableSequence > 0) producer.writeBusEvent(LEAN_RECORD.DURABLE, endTick, { sequence: durableSequence, phase: 'open' });
  if (reply?.journalFullRebuild === true) {
    const ids = [];
    const generations = [];
    for (const [id, birth] of facts.births) { ids.push(id); generations.push(birth[0]); }
    producer.writeBusEvent(LEAN_RECORD.JOURNAL_REBUILD, endTick, {
      lifecycleGeneration: lifecycle,
      generation: Number.isSafeInteger(reply.journalRebuildGeneration) ? reply.journalRebuildGeneration : 0,
      ids, generations,
    });
  }
  if (facts.retired.ids.length) {
    producer.writeBusEvent(LEAN_RECORD.RETIRED, endTick, { lifecycleGeneration: lifecycle, ...facts.retired });
  }
  let skippedSpawns = 0;
  if (Array.isArray(reply?.spawnInfos)) {
    for (const info of reply.spawnInfos) {
      const id = info?.entityId;
      if (facts.lastStructural.get(id) === JOURNAL_KIND_DESTROY) { skippedSpawns++; continue; }
      const birth = facts.births.get(id);
      producer.writeRecord(EVENT_KIND.SPAWN, birth ? birth[1] : endTick, leanPayload(info, {
        lg: lifecycle,
        ag: Number.isSafeInteger(reply.admissionGeneration) ? reply.admissionGeneration : null,
        // null: no birth in this pack, so this refreshes the live body's info (the player after a
        // fit or hull change, a weapon pad whose offer changed); it is not a new life.
        jg: birth ? birth[0] : null,
      }));
    }
  }
  if (facts.visual.ids.length) {
    producer.writeBusEvent(LEAN_RECORD.VISUAL, endTick, { lifecycleGeneration: lifecycle, ...facts.visual });
  }
  if (Array.isArray(reply?.weaponVfxProjectiles)) {
    producer.writeBusEvent(LEAN_RECORD.WEAPON_VFX, endTick, {
      rows: reply.weaponVfxProjectiles, simTime: Number.isFinite(reply.simTime) ? reply.simTime : null,
    });
  }
  if (Array.isArray(reply?.entityVitals)) {
    for (const row of reply.entityVitals) {
      producer.writeRecord(EVENT_KIND.VITALS, endTick, Array.isArray(row)
        ? leanPayload(row[1], null, { entityId: row[0] })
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
      const claimId = ev.t === 'entity:killed' ? killFactClaimId(lifecycle, p) : null;
      const payload = leanPayload(p, envelope, claimId != null ? { claimId } : null);
      if (Object.hasOwn(HOT_KIND_FOR_EVENT, ev.t)) producer.writeEvent(ev.t, tick, payload);
      else producer.writeBusEvent(ev.t, tick, payload);
    } else {
      // Not a plain object: wrapped, and always as a bus event so the type survives.
      producer.writeBusEvent(ev.t, tick, leanPayload(p, envelope));
    }
  }
  if (durableSequence > 0) producer.writeBusEvent(LEAN_RECORD.DURABLE, endTick, { sequence: durableSequence, phase: 'post' });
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
  storageOps: 'durable', domainUpdates: 'durable', auxUpserts: 'durable', auxRemovals: 'durable',
  timeEffectsSnapshot: 'durable', settingsAcks: 'durable', rpcAcks: 'durable', spawnAcks: 'durable',
  commandAcks: 'durable', inputPublishes: 'durable', inputPublishCount: 'durable', warmStubs: 'durable',
  commandSequence: 'durable', lifecycleGeneration: 'durable', tick: 'durable', stateTick: 'durable',
  simTime: 'durable', clockAccumulator: 'durable', foldsApplied: 'durable',
  systemProfile: 'durable', collectProbe: 'durable', domainProbe: 'durable', commandsProbe: 'durable',
  commandProbe: 'durable', auxJournalBreaches: 'durable', probePad: 'durable',
  clockDiagnostics: 'detail', workMs: 'detail', drainMs: 'detail', stepsMs: 'detail', tailMs: 'detail',
  packMs: 'detail', boundaryMs: 'detail', stepsRequested: 'detail', stepsExecuted: 'detail',
  domainShipBytes: 'detail', domainMarketShipBytes: 'detail', domainDiffMs: 'detail', clockShedSteps: 'detail',
  kind: 'local', seq: 'local', clockSequence: 'local', arrivalNs: 'local', sendNs: 'local',
  completedTick: 'local', completedTickCount: 'local', completedFullRebuildCount: 'local',
  journalFullRebuildStart: 'local', journalStart: 'local', journalEnd: 'local', journalValid: 'local',
});

const LEAN_DURABLE_LISTS = Object.freeze([
  'storageOps', 'domainUpdates', 'auxUpserts', 'auxRemovals', 'settingsAcks', 'rpcAcks', 'spawnAcks',
  'commandAcks', 'inputPublishes', 'warmStubs', 'probePad',
]);
const LEAN_DURABLE_PROBES = Object.freeze([
  'systemProfile', 'collectProbe', 'domainProbe', 'commandsProbe', 'commandProbe', 'auxJournalBreaches',
]);
const LEAN_DETAIL_WORK = Object.freeze([
  'workMs', 'drainMs', 'stepsMs', 'tailMs', 'packMs', 'boundaryMs', 'stepsRequested', 'stepsExecuted',
  'domainShipBytes', 'domainMarketShipBytes', 'domainDiffMs', 'clockShedSteps',
]);

/**
 * The turn's durable message, or null when it has nothing the reader does not already hold.
 * `memory` carries what was last posted ({ commandSequence, timeEffectsKey }) and is updated.
 * Pure apart from that (the test seam). Sequence and ring stamps are added by the caller.
 */
export function buildLeanDurable(reply, { detail = false, memory = {} } = {}) {
  const msg = {
    kind: LEAN_DURABLE_KIND,
    sequence: 0,
    lifecycleGeneration: Number.isSafeInteger(reply?.lifecycleGeneration) ? reply.lifecycleGeneration : 0,
    tick: reply?.tick,
    stateTick: reply?.stateTick,
    simTime: reply?.simTime,
    clockAccumulator: reply?.clockAccumulator,
    commandSequence: Number.isSafeInteger(reply?.commandSequence) ? reply.commandSequence : 0,
  };
  let needed = false;
  for (const key of LEAN_DURABLE_LISTS) {
    const list = reply?.[key];
    if (Array.isArray(list) && list.length) { msg[key] = list; needed = true; }
  }
  for (const key of LEAN_DURABLE_PROBES) {
    if (reply?.[key] != null) { msg[key] = reply[key]; needed = true; }
  }
  if (Number.isSafeInteger(reply?.foldsApplied) && reply.foldsApplied > 0) { msg.foldsApplied = reply.foldsApplied; needed = true; }
  if (Number.isSafeInteger(reply?.inputPublishCount) && reply.inputPublishCount > 0) {
    msg.inputPublishCount = reply.inputPublishCount;
  }
  if (reply?.timeEffectsSnapshot !== undefined) {
    let key;
    try { key = `${msg.lifecycleGeneration}|${JSON.stringify(reply.timeEffectsSnapshot)}`; } catch { key = null; }
    if (key === null || key !== memory.timeEffectsKey) {
      msg.timeEffectsSnapshot = reply.timeEffectsSnapshot;
      memory.timeEffectsKey = key;
      needed = true;
    }
  }
  if (msg.commandSequence !== memory.commandSequence) {
    memory.commandSequence = msg.commandSequence;
    needed = true;
  }
  if (detail) {
    if (reply?.clockDiagnostics) msg.clockDiagnostics = reply.clockDiagnostics;
    const work = {};
    for (const key of LEAN_DETAIL_WORK) if (reply?.[key] !== undefined) work[key] = reply[key];
    work.journalRecords = Number.isSafeInteger(reply?.pack?.count) ? reply.pack.count : 0;
    work.entityVitals = Array.isArray(reply?.entityVitals) ? reply.entityVitals.length : 0;
    work.events = Array.isArray(reply?.events) ? reply.events.length : 0;
    msg.work = work;
    needed = true;
  }
  return needed ? msg : null;
}

// Post queued durable messages in order. A shared reply ring that is full refuses the post: the
// message stays queued (never merged, never dropped) and the wire retry posts it later.
function flushLeanDurable() {
  const queue = lean.durableQueue;
  while (queue.length) {
    let posted;
    try {
      posted = postLaneRecord(queue[0]);
    } catch (error) {
      // An unpostable durable message cannot be skipped (it may hold save writes) and would fail
      // again on every retry: stop the lane through its error path, as a refused legacy reply does.
      localClock.active = false;
      localClock.stopped = true;
      cancelLocalClockWake();
      throw error;
    }
    if (!posted) {
      lean.durableRetries++;
      scheduleWireRetry();
      return false;
    }
    queue.shift();
    lean.durablePosts++;
  }
  return true;
}

// One lean turn: ring records, then the durable message (with the ring's spill), then trim.
function publishLeanTurn(reply, detail) {
  const producer = lean.producer;
  const boundaries = lean.boundaries;
  lean.boundaries = [];
  lean.pendingInputPublishCount += Number.isSafeInteger(reply.inputPublishCount) ? reply.inputPublishCount : 0;
  const memory = { commandSequence: lean.lastCommandSequence, timeEffectsKey: lean.lastTimeEffectsKey };
  const durable = buildLeanDurable(reply, { detail, memory });
  if (durable) {
    durable.sequence = ++lean.durableSequence;
    if (lean.pendingInputPublishCount > 0) durable.inputPublishCount = lean.pendingInputPublishCount;
    lean.pendingInputPublishCount = 0;
  }
  const stamps = writeLeanTurnRecords(producer, reply, { boundaries, durableSequence: durable ? durable.sequence : 0 });
  lean.lastCommandSequence = memory.commandSequence;
  lean.lastTimeEffectsKey = memory.timeEffectsKey;
  lean.turns++;
  lean.records += stamps.endSeq - stamps.firstSeq;
  lean.skippedRetiredSpawns += stamps.skippedSpawns;
  // The pack has been read: a shared journal slot goes back to the arena now (nobody else holds it).
  localReleaseUnpublishedPack(reply.pack);
  if (Number.isSafeInteger(reply.journalEnd) && reply.journalEnd > lean.journalEnd) lean.journalEnd = reply.journalEnd;
  const spill = producer.takeSpill();
  let message = durable;
  if (spill && !message) {
    message = { kind: LEAN_DURABLE_KIND, sequence: 0, lifecycleGeneration: durableLifecycle(reply),
      tick: reply.tick, stateTick: reply.stateTick, simTime: reply.simTime };
  }
  if (!message) return;
  message.ringEpoch = producer.epoch;
  message.ringSeqStart = stamps.firstSeq;
  message.ringSeqEvents = stamps.eventsSeq;
  message.ringSeqEnd = stamps.endSeq;
  if (spill) message.spill = spill;
  lean.durableQueue.push(message);
  flushLeanDurable();
}

function durableLifecycle(reply) {
  return Number.isSafeInteger(reply?.lifecycleGeneration) ? reply.lifecycleGeneration : 0;
}

const combatPacketOptions = { attachmentCapacity: 1, cueCapacity: 0, beamCapacity: ACTIVE_COMBAT_BEAM_CAPACITY };
let combatDrawTransport = null;
let combatDrawWriter = null;
let combatDrawDescriptor = null;
let combatDrawLifecycle = -1;
let stagedCombatPicture = null;
let pendingCombatPictureOpening = null;
let combatDrawEpoch = 0;
let combatDrawAdmission = 0;
let requestedDrawAdmission = 0;
let fillProjectileRows = null;
let appendCombatActorRows = null;
let combatDrawPlayer = null;
let combatDrawSector = null;
let combatDrawEntities = null;
let combatDrawEnterSerial = null;
let combatPoseState = null;
let combatPoseTick = -1;
const lastFlightPictureCommit = { state: null, tick: -1, commits: {} };
let foundryWave = null;
let adventurePictureScene = null;
const collectAdventurePlacePicture = createAdventurePlacePictureCollector();
const collectAdventureFieldPicture = createAdventureFieldPictureCollector();
const collectAdventureFarPicture = createAdventureFarPictureCollector();
const requiredOutcomes = createRequiredCombatOutcomeProducer();
const fillCombatLineAcquisition = createCombatLineAcquisitionWriter();
let postedOutcomeSequence = 0;
let outcomePostFailures = 0;
let outcomeCreditRetry = null;
let retryOutcomePost = false;
let retryInputReceiptPost = false;
let pendingContinuePicture = null;
let continueAdmissionDisposition = null;
let heldContinueSource = null;
let wireRetry = null;
let wireRetryDelay = 25;

function scheduleWireRetry() {
  if (wireRetry != null || localClock.stopped) return;
  wireRetry = setTimeout(() => {
    wireRetry = null;
    if (localClock.stopped) return;
    wireRetryDelay = Math.min(wireRetryDelay * 2, 250);
    postCombatDrawTransfer();
    if (poseTransferRetry) postPoseTableTransfer();
    if (retryOutcomePost) postRequiredCombatOutcomes();
    if (retryInputReceiptPost) postFlightActionReceipts();
    if (pendingContinuePicture) postContinuePicture();
    if (lean.durableQueue.length) {
      try { flushLeanDurable(); } catch (error) {
        postErrorToMain({ kind: 'error', message: error?.message || String(error), stack: error?.stack || null });
      }
    }
    if (wireRetry == null) wireRetryDelay = 25;
  }, wireRetryDelay);
}

function acceptDrawAdmission(message) {
  if (Number.isSafeInteger(message.admissionGeneration) && message.admissionGeneration > requestedDrawAdmission) {
    retireStagedCombatPicture('admission-changed');
    requestedDrawAdmission = message.admissionGeneration;
  }
}

function postCombatDrawTransfer() {
  postCombatPictureTransfer(posePort || self, combatDrawWriter, combatDrawAdmission, localWallNowMs, scheduleWireRetry);
}

function releaseCombatDrawTransfer(msg) {
  if (combatDrawWriter?.returnCredit(msg)) postCombatDrawTransfer();
}

function retireStagedCombatPicture(reason) {
  heldContinueSource = null;
  stagedCombatPicture?.retire(reason);
  stagedCombatPicture = null;
}

function finishCombatPictureOpening(opening, sample, reason) {
  if (pendingCombatPictureOpening !== opening) return;
  pendingCombatPictureOpening = null;
  if (opening.restore && heldContinueSource?.admission === opening.admissionGeneration
    && heldContinueSource.epoch === opening.restore.epoch) heldContinueSource = null;
  const { port, priming, arrival, restore, handback, ...identity } = opening;
  if (!sample) rejectCombatPictureSource(port, identity, reason);
  self.postMessage({ kind: 'combatPictureOpening', ...identity, sample, ...(sample ? {} : { reason }) });
}

function captureFoundryWave(state, payload) {
  foundryWave = null;
  const run = state.run;
  const plan = payload?.plan;
  const wave = payload?.wave;
  if (!combatDrawTransport || run?.ruleset !== SWARM_RULESET || typeof run.arenaId !== 'string' || !run.arenaId
    || !Number.isSafeInteger(run.retireToken) || plan?.mode !== SWARM_RULESET
    || plan.ok === false || !Array.isArray(plan.schedule) || wave !== run.wave) return;
  const player = state.entities.get(state.playerId);
  if (!player || !Number.isSafeInteger(player.occupantGeneration)) return;
  foundryWave = {
    player,
    enterSerial: state.world?.enterSerial,
    descriptor: {
      coverageTick: state.tick, arenaId: run.arenaId, sectorId: state.world?.currentSectorId,
      seed: run.seed, runToken: run.retireToken, wave, plan, playerId: player.id, playerGeneration: player.occupantGeneration,
      terrainStock: run.arenaMutators?.length ? [] : planSwarmTerrainStock({
        arenaId: run.arenaId, wave,
      }),
    },
  };
}

function foundryWaveFor(state, coverageTick) {
  if (!state || !foundryWave) return null;
  const { descriptor, player, enterSerial } = foundryWave;
  // Phase transitions replace state.run while preserving the authority's run token.
  const run = state.run;
  return coverageTick >= descriptor.coverageTick && run?.retireToken === descriptor.runToken
    && run.wave === descriptor.wave && run.arenaId === descriptor.arenaId
    && run.seed === descriptor.seed && run.wavePlanId === descriptor.plan.id
    && state.world?.currentSectorId === descriptor.sectorId && state.world?.enterSerial === enterSerial
    && state.playerId === descriptor.playerId && state.entities.get(state.playerId) === player
    && player.occupantGeneration === descriptor.playerGeneration ? descriptor : null;
}

function foundryStreamHintFor(state, wavePlan, coverageTick) {
  if (!wavePlan) return null;
  const stock = host.registry?.get('survivalWave')?.readNextSwarmReinforcementStock(state.run) ?? null;
  if (!stock && !foundryWave.streamHint) return null;
  if (stock !== foundryWave.streamStock) {
    const previous = foundryWave.streamHint;
    foundryWave.streamStock = stock;
    foundryWave.streamHint = Object.freeze({ runToken: wavePlan.runToken, wave: wavePlan.wave, coverageTick,
      revision: (previous?.revision ?? 0) + 1,
      ...(stock ?? { nextStreamIndex: previous.nextStreamIndex, enemyId: null, batchLimit: 0 }),
    });
  }
  return foundryWave.streamHint;
}

function adventureSceneFor(state, coverageTick, restored = false) {
  const world = state?.world;
  if (!state || (!restored && state.mode !== 'flight') || state.run?.kind !== 'adventure' || !world?.activeSector) return null;
  const { currentSectorId: sectorId, enterSerial, frameOrigin, frameOriginSeq } = world;
  const player = state.entities.get(state.playerId);
  if (!player || player.alive === false || !Number.isSafeInteger(player.occupantGeneration)
      || player.occupantGeneration < 1 || typeof sectorId !== 'string' || !sectorId
      || !Number.isSafeInteger(enterSerial) || enterSerial < 0 || !Number.isSafeInteger(state.meta?.seed)
      || !Number.isSafeInteger(frameOriginSeq) || frameOriginSeq < 0
      || !Number.isFinite(frameOrigin?.x) || !Number.isFinite(frameOrigin?.z)) return null;
  const requiredPlaces = [];
  for (const rows of [world.activeSector.stations, world.activeSector.gates]) {
    for (const { id } of rows ?? []) {
      const entity = state.entities.get(id);
      if (entity?.type !== 'station' || entity.alive === false) continue;
      if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(entity.occupantGeneration)
          || entity.occupantGeneration < 1) return null;
      requiredPlaces.push({ id, occupantGeneration: entity.occupantGeneration });
    }
  }
  const placePicture = collectAdventurePlacePicture(state);
  const fieldPicture = collectAdventureFieldPicture(state);
  const farPicture = collectAdventureFarPicture(state);
  const focusId = state.player?.targetId ?? player.targetId;
  const targetId = Number.isSafeInteger(focusId) && focusId > 0 ? focusId : null;
  const playerMaxSpeed = Number.isFinite(player.maxSpeed) && player.maxSpeed > 0 ? player.maxSpeed : null;
  const pendingSpectrumRecipeKeys = restored || pendingCombatPictureOpening?.priming
    ? host.registry?.get('spectrum')?.readPendingPictureRecipeKeys?.(state, { restored }) : null;
  const previous = adventurePictureScene;
  if (previous?.epoch === combatDrawEpoch && previous.frameOriginSeq === frameOriginSeq
      && previous.sectorId === sectorId && previous.enterSerial === enterSerial && previous.seed === state.meta.seed
      && previous.playerId === player.id && previous.playerGeneration === player.occupantGeneration
      && previous.targetId === targetId && previous.playerMaxSpeed === playerMaxSpeed
      && previous.frameOrigin.x === frameOrigin.x && previous.frameOrigin.z === frameOrigin.z
      && sameAdventurePicture(previous.placePicture, placePicture)
      && sameAdventurePicture(previous.fieldPicture, fieldPicture)
      && sameAdventurePicture(previous.farPicture, farPicture)
      && (previous.pendingSpectrumRecipeKeys?.length ?? 0) === (pendingSpectrumRecipeKeys?.length ?? 0)
      && (!pendingSpectrumRecipeKeys?.length
        || pendingSpectrumRecipeKeys.every((key, index) => key === previous.pendingSpectrumRecipeKeys[index]))
      && previous.requiredPlaces.length === requiredPlaces.length
      && requiredPlaces.every(({ id, occupantGeneration }, index) => id === previous.requiredPlaces[index].id
        && occupantGeneration === previous.requiredPlaces[index].occupantGeneration)) return previous;
  adventurePictureScene = {
    epoch: combatDrawEpoch, revision: previous?.epoch === combatDrawEpoch ? previous.revision + 1 : 1,
    coverageTick, sectorId, enterSerial, seed: state.meta.seed,
    frameOrigin: { x: frameOrigin.x, z: frameOrigin.z }, frameOriginSeq,
    playerId: player.id, playerGeneration: player.occupantGeneration, targetId, playerMaxSpeed,
    requiredPlaces, placePicture, fieldPicture, farPicture,
    ...(pendingSpectrumRecipeKeys?.length ? { pendingSpectrumRecipeKeys } : null),
  };
  return adventurePictureScene;
}

function sameAdventurePicture(previous, next) {
  return previous === next || (next.status === 'unavailable' && previous?.status === next.status && previous.reason === next.reason);
}

function hasCoveredFoundryBanks(state, wave) {
  const prefix = `survival-room-w${wave}-`;
  let count = 0;
  for (const plate of state.entityIndex.stations) {
    if (plate.data?.roomKind === 'plate' && plate.data.roomSolidId?.startsWith(prefix)
      && appendCombatActorRows.coversPose(plate)) count++;
  }
  return count === 15;
}

function validHandbackDescriptor(handback) {
  return typeof handback?.sectorId === 'string' && handback.sectorId.length > 0
    && Number.isSafeInteger(handback.enterSerial) && handback.enterSerial >= 0
    && Number.isSafeInteger(handback.minimumTick) && handback.minimumTick >= 0
    && [handback.playerId, handback.playerGeneration, handback.epoch].every(value => Number.isSafeInteger(value) && value > 0)
    && (handback.kind === 'adventure'
      ? handback.arenaId === undefined && handback.runToken === undefined && handback.wave === undefined
      : handback.kind === 'foundry' && typeof handback.arenaId === 'string' && handback.arenaId.length > 0
        && Number.isSafeInteger(handback.runToken) && handback.runToken >= 0
        && Number.isSafeInteger(handback.wave) && handback.wave > 0);
}

function attachCombatPictureSource({ port, token, admissionGeneration, lifecycleGeneration, opening, arrival, restore, handback }) {
  if (!(port instanceof MessagePort) || port === posePort) return;
  const identity = {
    token, admissionGeneration, lifecycleGeneration, epoch: combatDrawEpoch,
    transport: combatDrawDescriptor ? 'shared' : 'transfer',
  };
  if (!localClock.enabled || localClock.stopped || !combatDrawTransport) {
    rejectCombatPictureSource(port, identity, 'unsupported');
    if (opening === true) {
      self.postMessage({ kind: 'combatPictureOpening', token, admissionGeneration, lifecycleGeneration,
        sample: null, reason: 'unsupported' });
    }
  } else if (opening === true) {
    const scopes = [arrival, restore, handback].filter(scope => scope !== undefined).length;
    const invalidArrival = arrival !== undefined && (typeof arrival?.sectorId !== 'string' || !arrival.sectorId
      || !Number.isSafeInteger(arrival.enterSerial) || arrival.enterSerial < 0
      || !Number.isSafeInteger(arrival.minimumTick) || arrival.minimumTick < 0);
    if (scopes > 1 || invalidArrival || (restore !== undefined && (!restore || typeof restore !== 'object'))
      || (handback !== undefined && !validHandbackDescriptor(handback))
      || pendingCombatPictureOpening || stagedCombatPicture?.active || admissionGeneration < requestedDrawAdmission
      || lifecycleGeneration < localClock.lifecycleGeneration) {
      rejectCombatPictureSource(port, identity, 'source-mismatch');
      self.postMessage({ kind: 'combatPictureOpening', token, admissionGeneration, lifecycleGeneration,
        sample: null, reason: 'source-mismatch' });
    } else {
      pendingCombatPictureOpening = { port, token, admissionGeneration, lifecycleGeneration, opening: true, arrival, restore, handback };
    }
  } else if (arrival !== undefined || restore !== undefined || handback !== undefined
    || !combatDrawWriter || admissionGeneration !== requestedDrawAdmission
    || admissionGeneration !== combatDrawAdmission || lifecycleGeneration !== localClock.lifecycleGeneration
    || lifecycleGeneration !== combatDrawLifecycle) {
    rejectCombatPictureSource(port, identity, 'source-mismatch');
  } else if (pendingCombatPictureOpening || stagedCombatPicture?.active) {
    rejectCombatPictureSource(port, identity, 'already-attached');
  } else {
    const wavePlan = foundryWaveFor(combatPoseState, combatPoseTick);
    stagedCombatPicture = stageCombatPictureSource(
      port, identity, combatDrawDescriptor, localWallNowMs, wavePlan, null,
      foundryStreamHintFor(combatPoseState, wavePlan, combatPoseTick),
    );
  }
}

function ensureCombatDrawWorld(state, stagedAdmission = null) {
  const player = state.entities.get(state.playerId) ?? null;
  const sector = state.world?.currentSectorId ?? null;
  const enterSerial = state.world?.enterSerial ?? null;
  const changedPlayer = player && combatDrawPlayer && player !== combatDrawPlayer;
  const changedWorld = changedPlayer || sector !== combatDrawSector
    || state.entities !== combatDrawEntities || enterSerial !== combatDrawEnterSerial;
  if (changedWorld && state.camera?.fieldRunwayFrame) state.camera.fieldRunwayFrame = null;
  if (stagedAdmission !== null || !combatDrawWriter || changedWorld
    || (pendingCombatPictureOpening && combatDrawAdmission !== requestedDrawAdmission)) {
    retireStagedCombatPicture('epoch-changed');
    combatDrawLifecycle = -1;
    combatDrawDescriptor = null;
    const epoch = combatDrawEpoch + 1;
    const admissionGeneration = stagedAdmission ?? requestedDrawAdmission;
    let writer;
    if (combatDrawTransport === 'shared') {
      try {
        // A spare main already holds lets the epoch announcement ride the reply ring: a new
        // world's combat picture binds on the next presented frame, not when a starved
        // message task finally runs. Without one, the descriptor itself must be a message.
        const spare = takeCombatDrawSpare();
        const descriptor = spare?.descriptor ?? createSharedCombatDrawPacket(undefined, combatPacketOptions);
        if (descriptor) {
          writer = createCombatDrawPacketWriter(descriptor, combatPacketOptions);
          let announced = false;
          if (spare) {
            try { announced = postLaneRecord({ kind: 'combatDrawShared', epoch, admissionGeneration, spareId: spare.id }); }
            catch { announced = false; }
          }
          if (!announced) self.postMessage({ kind: 'combatDrawShared', epoch, admissionGeneration, descriptor });
          combatDrawDescriptor = descriptor;
        }
      } catch {
        writer = null;
      }
      offerCombatDrawSpare();
    }
    combatDrawWriter = writer ?? createCombatDrawPacketWriter(null, combatPacketOptions);
    combatDrawEpoch = epoch;
    combatDrawAdmission = admissionGeneration;
    combatDrawSector = sector;
    combatDrawPlayer = player;
    combatDrawEntities = state.entities;
    combatDrawEnterSerial = enterSerial;
    fillProjectileRows = createProjectileDrawWriter();
    requiredOutcomes.reset(epoch);
    if (outcomeCreditRetry !== null) clearTimeout(outcomeCreditRetry);
    outcomeCreditRetry = null;
    postedOutcomeSequence = 0;
    retryOutcomePost = false;
  }
  if (player) combatDrawPlayer = player;
}

// Spare shared combat packets, minted here and handed to main ahead of need (setup traffic;
// main acknowledges each). Only an acknowledged spare can be named from the reply ring.
const combatDrawSpares = [];
let combatDrawSpareId = 0;
function offerCombatDrawSpare() {
  if (!sabEnv || combatDrawTransport !== 'shared' || localClock.stopped || combatDrawSpares.length) return;
  let descriptor = null;
  try { descriptor = createSharedCombatDrawPacket(undefined, combatPacketOptions); } catch { descriptor = null; }
  if (!descriptor) return;
  const spare = { id: ++combatDrawSpareId, descriptor, acknowledged: false };
  try {
    self.postMessage({ kind: 'combatDrawSpare', id: spare.id, descriptor });
    combatDrawSpares.push(spare);
  } catch { /* the epoch falls back to announcing its descriptor by message */ }
}
function acknowledgeCombatDrawSpare(msg) {
  const spare = combatDrawSpares.find(candidate => candidate.id === msg.id);
  if (spare) spare.acknowledged = true;
}
function takeCombatDrawSpare() {
  if (!sabEnv) return null;
  const index = combatDrawSpares.findIndex(candidate => candidate.acknowledged);
  return index < 0 ? null : combatDrawSpares.splice(index, 1)[0];
}

function captureRequiredCombatOutcome(state, event, receipt) {
  const p = event.p;
  if (!isRequiredCombatOutcome(event.t, p, state.playerId)) return false;
  ensureCombatDrawWorld(state);
  if (event.t === 'entity:killed') {
    // The kill fact is not paint and must not wait for either the outcome ring or a presented
    // coverage watermark. Send one tiny fire-and-forget copy beside the visual outcome; first-wins
    // dedupe on main keeps the later reliable FIFO copy from replaying it.
    try {
      const fact = {
        kind: 'requiredGameplayFact', factKind: event.t, epoch: combatDrawEpoch,
        lifecycleGeneration: localClock.lifecycleGeneration,
        admissionGeneration: combatDrawAdmission, tick: state.tick,
        mode: event.m, enterSerial: event.es, payload: p,
      };
      // Lean readers claim a kill once by this id; the ring's copy of the event carries the same.
      if (lean.enabled) fact.claimId = killFactClaimId(localClock.lifecycleGeneration, p);
      if (!gameplayFactWriter?.write(fact) && !postLaneRecord(fact)) self.postMessage(fact);
    } catch { /* the reliable FIFO copy remains as the lossless fallback */ }
  }
  // A newly fired beam and its damage sweep share one endpoint. Retain that one
  // fresh vector until the native commit so the start and packet agree on cover.
  const payload = event.t === 'combat:fire' && p.continuous === true && receipt?.to
    ? { ...p, to: receipt.to } : p;
  // A exhausted presentation queue cannot interrupt the simulation's own bus delivery.
  // A refused record stays on the existing reliable reply and the capacity failure is counted.
  const captured = requiredOutcomes.capture({
    kind: event.t, tick: state.tick, world: combatDrawSector, run: state.run?.seed ?? state.meta?.seed ?? null,
    actionSequence: p.lineActionReceipt?.sequence ?? null,
    admissionGeneration: combatDrawAdmission, mode: event.m, enterSerial: event.es,
    payload, nativeImpact: event.nativeImpact === true,
  });
  // Impact receipts are gameplay facts as well as paint. Credits, XP, contracts and
  // UI receipts keep their reliable copy; only their render/audio layer moves here, and only
  // when this capture succeeded. A refused capture leaves the reliable copy to paint itself.
  return stampCapturedImpactCue(event, captured);
}

function retryRequiredOutcomeCredit() {
  if (outcomeCreditRetry !== null) return;
  outcomeCreditRetry = setTimeout(() => {
    outcomeCreditRetry = null;
    if (!localClock.stopped) postRequiredCombatOutcomes(true);
  }, 250);
}

function postRequiredCombatOutcomes(retryCredit = false) {
  const { acknowledged } = requiredOutcomes.getStats();
  if (outcomeCreditRetry !== null && acknowledged >= postedOutcomeSequence) {
    clearTimeout(outcomeCreditRetry);
    outcomeCreditRetry = null;
  }
  if (!retryCredit && postedOutcomeSequence > acknowledged) return;
  const batch = requiredOutcomes.pending();
  if (!batch) return;
  try {
    if (!postLaneRecord({ kind: 'requiredCombatOutcomes', admissionGeneration: combatDrawAdmission, ...batch }, posePort || self)) {
      throw new Error('reply ring full');
    }
    postedOutcomeSequence = batch.records.at(-1).sequence;
    retryOutcomePost = false;
    retryRequiredOutcomeCredit();
  } catch {
    outcomePostFailures++;
    retryOutcomePost = true;
    if (postedOutcomeSequence <= acknowledged) scheduleWireRetry();
    else retryRequiredOutcomeCredit();
  }
}

function releaseRequiredCombatOutcomes(credit) {
  if (requiredOutcomes.ack(credit)) postRequiredCombatOutcomes();
}

function postFlightActionReceipts() {
  const records = peekFlightActionReceipts();
  if (!records) { retryInputReceiptPost = false; return; }
  try {
    if (!postLaneRecord({ kind: 'flightActionReceipts', records }, posePort || self)) throw new Error('reply ring full');
    acknowledgeFlightActions(records.at(-1).sequence);
    retryInputReceiptPost = false;
  } catch {
    retryInputReceiptPost = true;
    scheduleWireRetry();
  }
}

function publishCombatDraw(state, commits, stagedAdmission = null, captureWorkerRestore = false) {
  combatPoseState = null;
  ensureCombatDrawWorld(state, stagedAdmission);
  const coverage = { epoch: combatDrawEpoch, coverageTick: state.tick, gameplayCommit: commits.gameplay };
  const opening = pendingCombatPictureOpening;
  const needsStagedScene = stagedCombatPicture?.active === true || opening?.priming === true;
  const wavePlan = needsStagedScene ? foundryWaveFor(state, coverage.coverageTick) : null;
  const foundryStreamHint = needsStagedScene
    ? foundryStreamHintFor(state, wavePlan, coverage.coverageTick) : null;
  let restoredScene = null;
  const captureRestore = captureWorkerRestore && stagedAdmission !== null && state.run?.kind === 'adventure';
  if (captureRestore) {
    try {
      restoredScene = adventureSceneFor(state, coverage.coverageTick, true);
    } catch (_) { /* Native Continue still owns the original restored picture. */ }
  }
  const adventureScene = restoredScene ?? (needsStagedScene && !wavePlan
    ? adventureSceneFor(state, coverage.coverageTick) : null);
  // Send the plan before publishing its first bank or transferring the first packet.
  // Shared readers also match the plan to the installed room wave.
  if (stagedCombatPicture?.active) {
    stagedCombatPicture.publishWavePlan(wavePlan);
    stagedCombatPicture.publishFoundryStreamHint(foundryStreamHint);
  }
  const sequence = writeCommittedCombatFrame(combatDrawWriter, state, coverage, {
    admissionGeneration: combatDrawAdmission,
    lifecycleGeneration: localClock.lifecycleGeneration,
    physicsCommit: commits.physics,
    timeOrigin: globalThis.performance?.timeOrigin ?? 0,
    monotonicMs: localNowMs(),
    resolvedInputSequence: commits.resolvedInputSequence,
    adventureSceneRevision: adventureScene?.revision ?? 0,
    outcomes: requiredOutcomes,
    fillProjectileRows,
    appendCombatActorRows,
    fillAcquisition: fillCombatLineAcquisition,
  });
  if (sequence) {
    combatDrawLifecycle = localClock.lifecycleGeneration;
    combatPoseState = state;
    combatPoseTick = state.tick;
    const sealed = requiredOutcomes.seal(coverage);
    if (captureRestore) {
      heldContinueSource = captureHeldContinueSource(state, stagedAdmission, sequence, restoredScene);
    }
    const openingScene = wavePlan ?? adventureScene;
    if (opening?.priming && openingScene && combatDrawAdmission === opening.admissionGeneration
      && combatDrawLifecycle === opening.lifecycleGeneration
      && appendCombatActorRows.coversPose(state.entities.get(openingScene.playerId))) {
      const uncovered = adventureScene?.requiredPlaces.find(({ id }) => !appendCombatActorRows.coversPose(state.entities.get(id)));
      const anchorsCovered = wavePlan ? hasCoveredFoundryBanks(state, wavePlan.wave) : !uncovered;
      if (anchorsCovered) {
        const { port, priming, arrival, restore, handback, ...source } = opening;
        const identity = { ...source, epoch: combatDrawEpoch, transport: combatDrawDescriptor ? 'shared' : 'transfer' };
        const candidate = stageCombatPictureSource(
          port, identity, combatDrawDescriptor, localWallNowMs, wavePlan, adventureScene, foundryStreamHint,
        );
        if (candidate.active && (combatDrawDescriptor || candidate.publish(combatDrawWriter))) {
          stagedCombatPicture = candidate;
          finishCombatPictureOpening(opening, { ...coverage, sequence, playerId: openingScene.playerId,
            ...(handback ? { physicsCommit: commits.physics } : null),
            ...(arrival || handback ? { sectorId: openingScene.sectorId,
              enterSerial: openingScene.enterSerial ?? state.world.enterSerial,
              playerGeneration: openingScene.playerGeneration } : null),
            ...(handback && wavePlan ? { arenaId: wavePlan.arenaId, runToken: wavePlan.runToken, wave: wavePlan.wave } : null) }, null);
        } else {
          finishCombatPictureOpening(opening, null, 'sample-post-failed');
        }
      } else if (uncovered && (opening.arrival || opening.handback)) {
        const entity = state.entities.get(uncovered.id);
        finishCombatPictureOpening(opening, null,
          `${opening.handback ? 'handback' : 'arrival'}-required-life-uncovered:${entity?.data?.stationId ?? uncovered.id}`);
      } else if (opening.handback) {
        finishCombatPictureOpening(opening, null, 'handback-foundry-banks-uncovered');
      }
    }
    stagedCombatPicture?.publishAdventureScene(adventureScene);
    stagedCombatPicture?.publish(combatDrawWriter);
    postCombatDrawTransfer();
    if (sealed > 0 || retryOutcomePost) postRequiredCombatOutcomes();
  }
  return sequence;
}

function captureHeldContinueSource(state, admission, sequence, scene) {
  const sample = { admission, epoch: combatDrawEpoch, sequence };
  if (!scene) return { ...sample, failure: 'restore-scene-unavailable' };
  if (!appendCombatActorRows.coversPose(state.entities.get(scene.playerId))) {
    return { ...sample, failure: 'restore-player-uncovered' };
  }
  const missingPlace = scene.requiredPlaces.find(({ id }) => !appendCombatActorRows.coversPose(state.entities.get(id)));
  if (missingPlace) return { ...sample, failure: `restore-required-life-uncovered:${missingPlace.id}` };
  // The ordinary transfer post takes the pending buffer. Retain one copy of
  // this exact restore sample for a second reader that may attach later.
  try {
    const transfer = combatDrawDescriptor ? null : combatDrawWriter.copyPendingTransfer();
    if (combatDrawDescriptor || transfer) return { ...sample, descriptor: combatDrawDescriptor, transfer, scene };
  } catch (_) { /* The original native receipt still owns Continue admission. */ }
  return { ...sample, failure: 'restore-transfer-unavailable' };
}

function postContinuePicture() {
  if (pendingContinuePicture.admission !== requestedDrawAdmission || !continueAdmissionHeld()) {
    pendingContinuePicture = null;
    return;
  }
  try {
    (posePort || self).postMessage(pendingContinuePicture);
    pendingContinuePicture = null;
  } catch {
    scheduleWireRetry();
  }
}

function publishRestorePicture(state, identity, journal, captureWorkerRestore) {
  if (identity.admission !== requestedDrawAdmission) return null;
  resetLocalClockTiming();
  const packetSequence = publishCombatDraw(state, {
    gameplay: 0, physics: 0, resolvedInputSequence: flightStepDiagnostics()?.resolvedInputSequence ?? 0,
  }, identity.admission, captureWorkerRestore);
  if (!packetSequence) throw new Error('Continue picture publication rejected');
  continueAdmissionDisposition = null;
  // Compatibility actors also need their restored pose while the clock is held.
  writePoseTable(state, journal);
  postPoseTableTransfer();
  const receipt = { kind: 'continuePictureStaged', ...identity, epoch: combatDrawEpoch, packetSequence };
  const ilexArkMotionFrame = host.registry.get('ilexArk')?.readRestoredCarrierVaultMotionFrame();
  // The held picture can reach the renderer before the compatibility vitals reply.
  if (ilexArkMotionFrame) receipt.ilexArkMotionFrame = ilexArkMotionFrame;
  pendingContinuePicture = receipt;
  postContinuePicture();
  return receipt;
}

function applyContinueAdmissionReady(receipt, source, allowOpen) {
  if (receipt == null) return;
  // A repeated readiness token is harmless and must not replace the acceptance receipt.
  if (!continueAdmissionHeld() && continueAdmissionDisposition?.status === 'accepted'
      && continueAdmissionDisposition.admission === receipt.admission) return;
  const decision = resolveContinueAdmission(receipt, requestedDrawAdmission, allowOpen);
  if (decision.status === 'accepted') {
    heldContinueSource = null;
    localClock.active = true;
    localClock.accumulator = 0;
    resetLocalClockTiming();
  }
  continueAdmissionDisposition = {
    ...decision, source, admission: receipt.admission, requestedAdmission: requestedDrawAdmission,
    lifecycleGeneration: localClock.lifecycleGeneration, clockActive: localClock.active,
    clockScale: localClock.scale, effectiveScale: effectiveTimeScale(),
  };
}

const { host, tick, init, finalize, shutdown, drainStorageOps, hasPendingDurable, reclaimLaneStorage,
  applyPresentationTimeEffects, effectiveTimeScale, flightStepDiagnostics, releaseFlightControls,
  peekFlightActionReceipts, acknowledgeFlightActions,
  continueAdmissionHeld, inspectContinueAdmission, resolveContinueAdmission,
  openSimulationTurn, advanceSimulationTurn, projectSimulationTurn } = createSimHost({
  onAsyncSaveReady: requestAsyncSaveReply,
  onStep: onSimStep,
  onFlightCommit(state, commits) {
    const committed = lastFlightPictureCommit;
    committed.state = state;
    committed.tick = state.tick;
    committed.world = state.world;
    committed.entities = state.entities;
    committed.sectorId = state.world?.currentSectorId;
    committed.enterSerial = state.world?.enterSerial;
    committed.player = state.entities.get(state.playerId);
    committed.admission = requestedDrawAdmission;
    committed.lifecycle = localClock.lifecycleGeneration;
    committed.commits.gameplay = commits.gameplay;
    committed.commits.physics = commits.physics;
    committed.commits.resolvedInputSequence = commits.resolvedInputSequence;
    const sequence = publishCombatDraw(state, commits);
    if (sequence) {
      committed.writer = combatDrawWriter;
      committed.epoch = combatDrawEpoch;
      committed.wavePlan = foundryWave?.descriptor ?? null;
      committed.activeSector = state.world?.activeSector;
      committed.frameOriginSeq = state.world?.frameOriginSeq;
    }
    return sequence;
  },
  onRestorePicture: publishRestorePicture,
  onFlightSpawn: (state, entity) => appendCombatActorRows?.recordBirth(state, entity),
  onFlightOutcome: captureRequiredCombatOutcome,
  onWavePlanned: captureFoundryWave,
  poseTableOwnsTransforms: () => poseWriter !== null && !localClock.stopped,
});

let chain = Promise.resolve();
let rehearsed = false;
let sabEnv = null;
let directiveDecodeFailed = false;

// One reply path. In a shared realm every per-frame record for main (clock replies, outcome
// batches, input receipts, epoch announcements, errors) rides the reply ring, which the
// presented frame drains itself; message tasks can starve for seconds in a heavy fight while
// animation frames keep running. The try-post never blocks this thread: a full ring returns
// false and the caller keeps its record for its existing retry. Without shared memory the
// record is posted on `port` as before.
function postLaneRecord(msg, port = self) {
  if (!sabEnv) {
    port.postMessage(msg);
    return true;
  }
  return typeof sabEnvelopeTryPostReply(sabEnv, msg, SAB_ENV_KIND.OTHER) === 'number';
}

function postErrorToMain(msg) {
  try {
    if (sabEnv && typeof sabEnvelopeTryPostReply(sabEnv, msg, SAB_ENV_KIND.ERROR) === 'number') return;
  } catch { /* an unencodable error still reaches main as a message */ }
  self.postMessage(msg);
}

// The browser production lane can keep authoritative time moving while the
// main thread is inside a long render/driver task. The scheduler deliberately
// has one outstanding presentation reply: intermediate journal packs are
// retained as a bounded contiguous range, while every durable side-channel
// item is retained. A rebuild is reserved for a gap, a cap overflow, or an
// authoritative journal rebuild.
const LOCAL_FIXED_DT = 1 / 60;
const LOCAL_MAX_STEPS = 4;
// Reply work budget for the local accumulator's catch-up batch: once the host
// has spent this much wall time inside one tick directive it stops early and
// leaves the unexecuted steps in the bounded accumulator. A heavy step yields
// a reply before the worker spends another task on the remaining ticks.
// Explicit-step directives (tape/replay/verification) carry no budget and
// always run exactly the steps requested.
// PERF-02: every directive also pays a fixed tail (command drain, vitals walk,
// domain diff, journal pack, postMessage, wake turnaround) measured at ~2 ms
// since the pose table took poses and vitals off the reply (NO-FREEZE, 2026-11-21).
// BATCH CAP (owner bug 2026-11-21): a 4-step catch-up batch of today's ~12 ms
// Swarm steps never reached the old 72 ms budget, so one directive owned the
// worker for 50-80 ms — poses, replies and heartbeats all queued behind it, the
// accumulator compounded, and the world diluted to 0.72x while frames kept
// presenting. 14 ms lets one heavy step (or two light steps) plus its tail fit
// a directive; the rest stays as bounded accumulator debt for the next timer
// turn. Step sequence is unchanged — only how steps group into directives — so
// determinism and the replay golden are untouched. Explicit-step directives
// (tape/replay/verification) carry no budget and always run exactly.
const LOCAL_WORK_BUDGET_MS = 14;
const LOCAL_DETAIL_INTERVAL_MS = 100;
// ONE WORLD CLOCK: the ordinary clock carries at most a few ticks of debt. When the simulation
// cannot keep up, the world LOSES the time (it runs slow, all layers together) instead of banking
// up to a second of it and replaying that at two steps a wake — the fast-forward after a slow patch.
// Pacing only: which steps run, and their order, is unchanged, so the replay golden is untouched.
const LOCAL_MAX_DEBT_TICKS = 3;
const LOCAL_MAX_DEBT_SECONDS = LOCAL_MAX_DEBT_TICKS / 60;
const LOCAL_DURABLE_LIMIT = 4096;
// Presentation-trigger rows replay onto the main bus only when a reply is
// actually published. Rows retained across a long ACK wait are stale by the
// time they land, and an unbounded tail is what turns a slow consumer into the
// multi-second main-lane apply that stops the world. Keep the newest bounded
// tail of expendable impact effects. Some events also carry correctness
// receipts, including save settlement and run lifecycle, so those stay queued.
const LOCAL_EVENT_RETAIN_LIMIT = 64;
// Optional input observer rows use a bounded recent history. Live play keeps
// only scalar input attribution and a count, even across merged replies.
const LOCAL_INPUT_PUBLISH_RETAIN_LIMIT = 64;
// Queued wire commands wait for the next fixed tick and the drain sits outside
// the step work budget — an input flood otherwise piles up unboundedly and the
// next tick pays the whole backlog in one synchronous run. Latest-wins rows
// (camera/viewport/timeEffects envelopes, pointer-move and sample dom payloads)
// are sheddable; correctness envelopes (key edges, input, bus, rpc, settings,
// spawn...) are never dropped — a lost keyup is a stuck key.
const LOCAL_PENDING_COMMAND_LIMIT = 1024;
const LOCAL_STALE_COMMAND_TYPES = new Set(['camera', 'viewport', 'timeEffects']);
const LOCAL_STALE_DOM_TYPES = new Set(['mousemove', 'pointermove', 'gamepadFrame', 'cursorProjection']);
function localCommandEnvelopeStale(env) {
  if (!env || typeof env.t !== 'string') return false;
  if (LOCAL_STALE_COMMAND_TYPES.has(env.t)) return true;
  return env.t === 'dom' && env.p?.d?.edge !== true && LOCAL_STALE_DOM_TYPES.has(env.p?.d?.type);
}

function advanceInputContext(generation) {
  if (!Number.isSafeInteger(generation) || generation <= localClock.lifecycleGeneration) return;
  // The candidate uses a fixed renderer lifecycle. Keep the picture route
  // isolated until the owner can bind the next lifecycle or hand back.
  retireStagedCombatPicture('lifecycle-changed');
  const pending = localClock.pendingCommands;
  const remaining = pending.filter((env) => env?.t !== 'dom' && env?.t !== 'input' && env?.t !== 'camera');
  localClock.rejectedContextInputs = (localClock.rejectedContextInputs || 0) + pending.length - remaining.length;
  localClock.pendingCommands = remaining;
  localClock.lifecycleGeneration = generation;
  releaseFlightControls('input-context-changed', generation);
  postFlightActionReceipts();
}
// FREEZE lane (2026-11-23): the hand's own stream — held-key repeats, mouse and pad motion, the
// cursor, input folds, camera, viewport, time effects, keepalive — never needs the read-model
// detail built at once. Before, ANY queued command forced the vitals walk and domain diff, and in
// flight the moving camera alone queues one every frame, so the 100 ms detail interval never
// applied while the player was flying: measured 0.36-0.70 detail builds per directive (old) vs
// 0.18-0.22 (new) in a live Swarm A/B. The detail is shadow/diff based, so deferring it to the
// next interval loses nothing. Commands whose answer the screen reads back (rpc, settings, bus,
// mode, spawn, nav, ui...) and fresh presses still build it at once.
// A fresh press or release (not an OS auto-repeat) still answers at once, so the HUD reacts to the
// press itself on the next reply; held keys, mouse motion and the per-frame samples do not.
const LOCAL_HAND_COMMAND_TYPES = new Set(['dom', 'input', 'camera', 'viewport', 'timeEffects', 'keepalive']);
// Every device's presses count, not only keyboard and mouse: a touch throw, a context-wheel verb,
// the drill screen's calls and ticks (its mirror contract is one tick stale), focus loss and a
// cancelled gesture answer at once too. The pad and touch surfaces post one sample per changed
// frame; the sender stamps `edge: true` on a sample whose buttons or touch verbs changed, so a
// press answers at once while a held stick or finger stays on the 100 ms interval.
const LOCAL_EDGE_DOM_TYPES = new Set(['keydown', 'keyup', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'click',
  'touchThrow', 'wheelVerb', 'drillCall', 'drillTick', 'blur', 'gestureCancel']);
const LOCAL_SAMPLE_DOM_TYPES = new Set(['gamepadFrame', 'touchFrame']);
function localCommandsNeedDetail(commands) {
  for (let i = 0; i < commands.length; i++) {
    const env = commands[i];
    if (!env || typeof env.t !== 'string' || !LOCAL_HAND_COMMAND_TYPES.has(env.t)) return true;
    if (env.t !== 'dom') continue;
    const d = env.p && env.p.d;
    if (!d) continue;
    if (LOCAL_EDGE_DOM_TYPES.has(d.type) && d.repeat !== true) return true;
    if (LOCAL_SAMPLE_DOM_TYPES.has(d.type) && d.edge === true) return true;
  }
  return false;
}
// A publish whose ACK never lands wedges sentAwaitingAck forever: every later
// tick only deepens the retained reply while presentation freezes at the last
// applied pose — invisible to the in-flight watchdog because nothing is in
// flight. Past this age the ACK is treated as lost (the apply died mid-flight
// or the consumer is hopelessly behind) and the lane re-baselines through the
// existing full-rebuild path instead of waiting indefinitely.
// NO-FREEZE (2026-11-21): the reply channel is ordered (postMessage FIFO), so an ACK that is
// merely late is never a lost range. Past this age the worker frees the outstanding reply
// credits and keeps publishing incrementally — bookkeeping only, never a rebuild, never a stop.
// Poses ride the shared pose table, so a slow consumer cannot freeze the picture either way.
// Measured 2026-11-21 (Electron Swarm): a 250 ms credit release let the worker post 30-67 replies
// ahead of a busy main thread whose own message queue was holding the ACKs, so spawns/destroys
// reached the picture seconds late (bodies drawn under an old identity). A late ACK now means
// "main is behind": the worker keeps merging into one retained reply instead of flooding the
// queue. Credits are freed only after a genuinely silent main (2 s), still without a rebuild.
const LOCAL_STALE_ACK_MS = 2000;
// Outstanding (un-ACKed) publish budget. Stop-and-wait on a single reply means
// every ACK round-trip beyond one tick merges into an ever-growing retained
// blob — bigger applies feed back into slower ACKs until the lane collapses
// into multi-second update cycles. A small window keeps per-tick replies
// small under mild congestion; the retained merge still bounds deep stalls.
// Two in flight: one being applied, one queued. More only deepens main's message backlog.
const LOCAL_MAX_UNACKED = 2;
const LOCAL_TIMER_MS = LOCAL_FIXED_DT * 1000;
const LOCAL_MAX_CONSECUTIVE_TASK_WAKES = 4;
// Presentation gaps are diagnostics. Clock control messages own deliberate pause and suspension.
const LOCAL_PRESENTATION_GAP_MS = 1000;
// PERF-02 lane accounting window. The clockDiagnostics scalars already diff
// across any two reads; a completed window adds the distribution facts (per-step
// worker cost, measured wake cadence) that bare counters cannot carry. Samples
// live only inside one 15 s window — the published shape stays scalar-only like
// the rest of clockDiagnostics.
const LOCAL_PERF_WINDOW_MS = 15000;
const LOCAL_PERF_SAMPLE_LIMIT = 8192;
const LOCAL_JOURNAL_SCALAR_STRIDE = 18;
const LOCAL_MERGED_PACK_MAX_RECORDS = 32768;
const LOCAL_MERGED_PACK_MAX_SEGMENTS = 64;
const localClock = {
  enabled: false,
  extendedFlightTiming: false,
  active: false,
  generation: 0,
  lifecycleGeneration: 0,
  scale: 0,
  accumulator: 0,
  anchorMs: 0,
  deadlineMs: 0,
  wake: null,
  consecutiveTaskWakes: 0,
  directiveTick: 0,
  replySequence: 0,
  commandSequence: 0,
  pendingCommandSequence: 0,
  // Highest main-lane command batch that completed successfully. Timer and
  // ACK-only replies retain this cumulative watermark so the main lane can
  // release a command flight even after the batch's own reply was coalesced.
  appliedCommandSequence: 0,
  pendingCommands: [],
  pendingAckJournalEnd: 0,
  trimmedJournalEnd: 0,
  sentAwaitingAck: false,
  sentClockSequence: 0,
  sentJournalEnd: 0,
  postedJournalRanges: new Map(),
  lastHeartbeatAtMs: 0,
  // Latest production time stamped by the main thread, in epoch milliseconds.
  // Unlike lastHeartbeatAtMs (worker message-processing time), this tells a
  // worker-congested beat batch apart from a main thread that truly stopped
  // producing frames.
  lastHeartbeatSentAtMs: 0,
  lastHeartbeatProductionGapMs: 0,
  lastHeartbeatProcessingLagMs: 0,
  // A gap between producer timestamps measures silence independently of message delivery.
  heartbeatSilences: 0,
  heartbeatSilenceMs: 0,
  // Ticks the wall clock has owed while active — stepped vs owed is the
  // sim/wall numerator and denominator the lane attributes.
  owedTicks: 0,
  unackedSequences: [],
  ackWatchdog: null,
  staleAckRecoveries: 0,
  shedEventCount: 0,
  shedInputPublishCount: 0,
  shedCommandCount: 0,
  latestReply: null,
  sabArena: null,
  needsRebuildOnSend: false,
  durableCount: 0,
  backpressured: false,
  backpressureEpisodes: 0,
  backpressureSinceMs: 0,
  backpressureTotalMs: 0,
  timerFires: 0,
  stepCount: 0,
  shedStepCount: 0,
  // Worker-silence attribution: a timer turn whose wall gap exceeds the previous turn's own work
  // by > LOCAL_LONG_GAP_MS was not step cost — the event loop was starved (GC, a long message
  // handler, timer clamping). Bounded ledger of the last few, shipped in clockDiagnostics.
  lastWorkMs: 0,
  lastWakeLateMs: 0,
  lastWakeViaTask: false,
  longGaps: [],
  budgetDeferredStepCount: 0,
  // Directives that built the full read-model detail (vitals walk + domain diff), and how many of
  // those were forced by a command batch rather than the detail interval.
  detailDirectives: 0,
  detailForcedByCommands: 0,
  detailSkippedHandOnly: 0,
  commandCount: 0,
  // E1 stall harness state (?simStall=): cycle of ms values, one consumed per local-clock tick.
  stallCycle: null,
  stallIndex: 0,
  oneShotStallMs: 0,
  stallApplications: 0,
  stallTotalMs: 0,
  // A slow authoritative tick must not leave one promise per timer turn queued
  // behind the shared directive chain. The next tick samples the elapsed wall
  // interval and applies the normal catch-up/shedding policy instead.
  tickQueued: false,
  saveReplyQueued: false,
  stopped: false,
};

function localNowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now() : Date.now();
}

function localHeartbeatClockKind() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    && Number.isFinite(performance.timeOrigin) ? 'performance' : 'date';
}

function localWallNowMs() {
  return localHeartbeatClockKind() === 'performance'
    ? performance.timeOrigin + performance.now() : Date.now();
}

function localHeartbeatAgeMs(nowMsValue, wallNowMsValue) {
  if (localClock.lastHeartbeatSentAtMs > 0) {
    return Math.max(0, wallNowMsValue - localClock.lastHeartbeatSentAtMs);
  }
  return localClock.lastHeartbeatAtMs > 0
    ? Math.max(0, nowMsValue - localClock.lastHeartbeatAtMs) : null;
}

// ---- E1 stall-injection harness (?simStall=) ----------------------------------------
// The faithful emulation of a heavy authoritative step is a BLOCKED worker event loop:
// no timers, no messages, no reply until the stall elapses — exactly what Rapier's
// 458 ms worst step does. Atomics.wait inside a DedicatedWorker blocks without spinning;
// the busy loop is the fallback where SAB/wait is unavailable.
let stallWaitCell = null;

function stallBlock(ms) {
  try {
    if (typeof SharedArrayBuffer === 'function' && typeof Atomics !== 'undefined'
      && typeof Atomics.wait === 'function') {
      if (!stallWaitCell) stallWaitCell = new Int32Array(new SharedArrayBuffer(4));
      Atomics.wait(stallWaitCell, 0, 0, ms);
      return;
    }
  } catch (_) { /* not blockable here — busy wait below */ }
  const until = localNowMs() + ms;
  while (localNowMs() < until) { /* emulate the step's CPU occupancy */ }
}

function runInjectedStall() {
  if (localClock.stopped) return;
  // One-shot stall requested at runtime by a probe (laneInjectStall); consumed by the next tick.
  let ms = 0;
  if (localClock.oneShotStallMs > 0) {
    ms = localClock.oneShotStallMs;
    localClock.oneShotStallMs = 0;
  } else {
    const cycle = localClock.stallCycle;
    if (!cycle || !cycle.length) return;
    ms = cycle[localClock.stallIndex % cycle.length];
    localClock.stallIndex++;
  }
  if (!(ms > 0)) return;
  const started = localNowMs();
  stallBlock(ms);
  localClock.stallApplications++;
  localClock.stallTotalMs += localNowMs() - started;
}

// Keep timer wakeups on the fixed-step deadline rather than adding a full
// interval after every asynchronous authoritative tick. A late callback (or a
// long tick) skips missed deadlines in one bounded jump; it never spins a
// zero-delay catch-up loop after the existing step cap has shed the debt.
export function nextLocalClockDeadline(deadlineMs, nowMs, intervalMs = LOCAL_TIMER_MS) {
  const interval = Number.isFinite(intervalMs) && intervalMs > 0 ? intervalMs : LOCAL_TIMER_MS;
  const now = Number.isFinite(nowMs) ? nowMs : 0;
  let next = Number.isFinite(deadlineMs) && deadlineMs > 0 ? deadlineMs : now;
  if (next <= now) {
    next += (Math.floor((now - next) / interval) + 1) * interval;
    // Floating-point phase ratios can land exactly on `now` after the skip.
    // Keep the returned deadline strictly future so a delayed worker cannot
    // manufacture a zero-delay timer turn.
    if (next <= now) next += interval;
  }
  return next;
}

const LOCAL_LONG_GAP_MS = 120;
function noteLocalLongGap(elapsedMs, now) {
  const idleMs = elapsedMs - (localClock.lastWorkMs || 0);
  if (!(idleMs > LOCAL_LONG_GAP_MS)) return;
  if (localClock.longGaps.length >= 8) localClock.longGaps.shift();
  localClock.longGaps.push({
    atMs: Math.round(now),
    gapMs: Math.round(elapsedMs),
    prevWorkMs: Math.round(localClock.lastWorkMs || 0),
    wakeLateMs: Math.round(localClock.lastWakeLateMs || 0),
    viaTask: localClock.lastWakeViaTask === true,
    heartbeatAgeMs: localHeartbeatAgeMs(now, localWallNowMs()),
  });
}

function localElapsedSeconds(elapsedMs) {
  const seconds = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs / 1000) : 0;
  return seconds;
}

function accrueLocalClockElapsed(elapsedMs) {
  const owedSeconds = localElapsedSeconds(elapsedMs) * localClock.scale;
  localClock.accumulator += owedSeconds;
  localClock.owedTicks += owedSeconds / LOCAL_FIXED_DT;
}

function resetLocalClockTiming() {
  if (localClock.wake) cancelLocalClockWake();
  // Do not count an intentional pause or lifecycle change as a presentation gap.
  localClock.lastHeartbeatAtMs = 0;
  localClock.lastHeartbeatSentAtMs = 0;
  localClock.lastHeartbeatProductionGapMs = 0;
  localClock.lastHeartbeatProcessingLagMs = 0;
  localClock.consecutiveTaskWakes = 0;
  localClock.anchorMs = localNowMs();
  localClock.deadlineMs = 0;
  // A pause or epoch boundary preserves only the sub-tick phase. Whole-step debt from
  // the previous flight interval must not execute after a hidden or paused interval.
  localClock.accumulator %= LOCAL_FIXED_DT;
  if (localClock.accumulator < 1e-12 || LOCAL_FIXED_DT - localClock.accumulator < 1e-12) {
    localClock.accumulator = 0;
  }
}

const LOCAL_DURABLE_KEYS = Object.freeze([
  'events', 'storageOps', 'rpcAcks', 'settingsAcks', 'spawnAcks',
  'commandAcks', 'inputPublishes',
  'spawnInfos', 'warmStubs',
  // Dev forced-stall harness only (laneForce padRows): inert durable rows main ignores.
  'probePad',
]);
// These reduce to latest read state, unlike one-shot events and lifecycle receipts.
// A newer vitals patch can omit fields that an older retained row still needs to deliver.
const LOCAL_LATEST_KEYS = Object.freeze(['entityVitals', 'domainUpdates']);
const localReplyLatestRows = new WeakMap();
const localReplyBlockedSpans = new WeakMap();

// A worker-local clock can finish several authoritative ticks before the main
// lane ACKs the previous presentation reply. Keep those ranges without
// copying the typed columns on every tick; the one flattening copy happens
// only when the coalesced reply is actually published. WeakMap metadata keeps
// the wire reply free of implementation-only fields.
const localReplyPackSegments = new WeakMap();
const localReplyNeedsRebuild = new WeakSet();

function localPackIsNonEmpty(pack) {
  if (!pack || !Number.isSafeInteger(pack.count) || pack.count <= 0
    || !Number.isSafeInteger(pack.start) || !Number.isSafeInteger(pack.end)
    || pack.end <= pack.start || pack.end - pack.start !== pack.count) return false;
  const scalarCount = pack.count * LOCAL_JOURNAL_SCALAR_STRIDE;
  return ArrayBuffer.isView(pack.scalars) && pack.scalars.length >= scalarCount
    && ArrayBuffer.isView(pack.kinds) && pack.kinds.length >= pack.count
    && ArrayBuffer.isView(pack.typeIndex) && pack.typeIndex.length >= pack.count;
}

function localReplySegments(reply) {
  if (!reply || typeof reply !== 'object') return [];
  const retained = localReplyPackSegments.get(reply);
  if (retained) return retained;
  return localPackIsNonEmpty(reply.pack) ? [reply.pack] : [];
}

function localReleaseUnpublishedPack(pack) {
  if (!pack || pack.sab !== true || !localClock.sabArena
    || !Number.isSafeInteger(pack.sabSlot)) return;
  try { sabFreePackSlot(localClock.sabArena.header, pack); } catch (_) { /* teardown is best-effort */ }
}

function localDropReplySegments(segments) {
  for (const pack of segments || []) localReleaseUnpublishedPack(pack);
}

function localCanAppendPack(segments, next) {
  if (!localPackIsNonEmpty(next) || !segments || segments.length === 0
    || segments.length >= LOCAL_MERGED_PACK_MAX_SEGMENTS) return false;
  const last = segments[segments.length - 1];
  if (!localPackIsNonEmpty(last) || last.end !== next.start) return false;
  let records = next.count;
  const types = new Set();
  for (const pack of segments) {
    records += pack.count;
    for (const type of Array.isArray(pack.typeTable) ? pack.typeTable : []) {
      if (typeof type === 'string') types.add(type);
    }
  }
  for (const type of Array.isArray(next.typeTable) ? next.typeTable : []) {
    if (typeof type === 'string') types.add(type);
  }
  return records <= LOCAL_MERGED_PACK_MAX_RECORDS && types.size <= 0xffff;
}

function localBuildMergedPack(segments) {
  if (!segments || segments.length < 2) return segments && segments[0];
  let count = 0;
  for (const pack of segments) count += pack.count;
  if (count <= 0 || count > LOCAL_MERGED_PACK_MAX_RECORDS) return null;
  const first = segments[0];
  const last = segments[segments.length - 1];
  const scalars = new Float64Array(count * LOCAL_JOURNAL_SCALAR_STRIDE);
  const kinds = new Uint8Array(count);
  const typeIndex = new Uint16Array(count);
  const typeTable = [];
  const typeIds = new Map();
  const spawnEntityIds = [];
  let offset = 0;
  for (const pack of segments) {
    const scalarLength = pack.count * LOCAL_JOURNAL_SCALAR_STRIDE;
    scalars.set(pack.scalars.subarray(0, scalarLength), offset * LOCAL_JOURNAL_SCALAR_STRIDE);
    kinds.set(pack.kinds.subarray(0, pack.count), offset);
    const sourceTypes = Array.isArray(pack.typeTable) ? pack.typeTable : [];
    for (let i = 0; i < pack.count; i++) {
      const sourceIndex = pack.typeIndex[i];
      const type = typeof sourceTypes[sourceIndex] === 'string' ? sourceTypes[sourceIndex] : '';
      let targetIndex = typeIds.get(type);
      if (targetIndex === undefined) {
        targetIndex = typeTable.length;
        if (targetIndex > 0xffff) return null;
        typeTable.push(type);
        typeIds.set(type, targetIndex);
      }
      typeIndex[offset + i] = targetIndex;
    }
    if (Array.isArray(pack.spawnEntityIds)) spawnEntityIds.push(...pack.spawnEntityIds);
    offset += pack.count;
  }
  return {
    count,
    scalars,
    kinds,
    typeIndex,
    typeTable,
    spawnEntityIds,
    start: first.start,
    end: last.end,
    sab: false,
    sabSlot: null,
  };
}

function localMaterializePack(reply) {
  const segments = localReplyPackSegments.get(reply);
  if (!segments || segments.length < 2) return reply && reply.pack;
  const merged = localBuildMergedPack(segments);
  if (!merged) return null;
  // Copying is complete before releasing any SAB slots. Clone-backed packs
  // simply become eligible for collection here.
  localDropReplySegments(segments);
  reply.pack = merged;
  reply.journalStart = merged.start;
  reply.journalEnd = merged.end;
  localReplyPackSegments.delete(reply);
  return merged;
}

function localArrayLength(reply, key) {
  return Array.isArray(reply && reply[key]) ? reply[key].length : 0;
}

function localLatestRowCount(reply, key) {
  return localReplyLatestRows.get(reply)?.get(key)?.size ?? localArrayLength(reply, key);
}

function localDurableCount(reply) {
  let count = 0;
  for (const key of LOCAL_DURABLE_KEYS) count += localArrayLength(reply, key);
  for (const key of LOCAL_LATEST_KEYS) count += localLatestRowCount(reply, key);
  count += localArrayLength(reply, 'auxUpserts') + localArrayLength(reply, 'auxRemovals');
  return count;
}

function localMergeAuxRows(previous, next) {
  if (!localArrayLength(next, 'auxUpserts') && !localArrayLength(next, 'auxRemovals')) return;
  const upserts = new Map((previous.auxUpserts || []).map(row => [row.id, row]));
  const removals = new Set(previous.auxRemovals);
  for (const row of next.auxUpserts || []) {
    removals.delete(row.id);
    upserts.set(row.id, row);
  }
  for (const id of next.auxRemovals || []) {
    upserts.delete(id);
    removals.add(id);
  }
  previous.auxUpserts = [...upserts.values()];
  previous.auxRemovals = [...removals];
}

function localMergeVitalPatch(previous, latest) {
  const oldFields = previous?.[1];
  const newFields = latest?.[1];
  if (!oldFields || !newFields) return latest;
  let merged = null;
  for (const key in oldFields) {
    if (!Object.hasOwn(oldFields, key) || oldFields[key] === undefined || newFields[key] !== undefined) continue;
    if (merged === null) merged = { ...newFields };
    merged[key] = oldFields[key];
  }
  return merged === null ? latest : [latest[0], merged];
}

function localMergeLatestRows(previous, next, key) {
  const incoming = Array.isArray(next?.[key]) ? next[key] : [];
  const vital = key === 'entityVitals';
  const spawns = vital && Array.isArray(next?.spawnInfos) ? next.spawnInfos : [];
  if (!incoming.length && !spawns.length) return;
  let tables = localReplyLatestRows.get(previous);
  if (!tables) localReplyLatestRows.set(previous, tables = new Map());
  let rows = tables.get(key);
  const identity = vital
    ? (row) => Number.isSafeInteger(row?.[0]) ? row[0] : Symbol()
    : (row) => Array.isArray(row?.segs) ? JSON.stringify(row.segs) : Symbol();
  if (!rows) {
    rows = new Map();
    for (const row of previous[key] || []) {
      const id = identity(row);
      rows.set(id, vital ? localMergeVitalPatch(rows.get(id), row) : row);
    }
    tables.set(key, rows);
    // The map now owns this field until publication; release the original array.
    previous[key] = undefined;
  }
  // Spawn/rebuild infos include a fresh complete vitals row. An older occupant's retained
  // scalars must not overwrite that row when a numeric id is retired and reused.
  for (const info of spawns) rows.delete(info?.entityId);
  for (const row of incoming) {
    const id = identity(row);
    // Preserve last-write order. A parent null/reset must stay after every older descendant,
    // while a later descendant may legitimately repopulate that reset container.
    const retained = vital ? localMergeVitalPatch(rows.get(id), row) : row;
    rows.delete(id);
    rows.set(id, retained);
  }
}

function localCompletedTickCount(reply) {
  if (!reply || !reply.completedTick || typeof reply.completedTick !== 'object') return 0;
  return Number.isSafeInteger(reply.completedTickCount) && reply.completedTickCount > 0
    ? reply.completedTickCount
    : (Number.isSafeInteger(reply.completedTick.coalescedCount) && reply.completedTick.coalescedCount > 0
      ? reply.completedTick.coalescedCount : 1);
}

function localCompletedFullRebuildCount(reply) {
  if (!reply || !reply.completedTick || typeof reply.completedTick !== 'object') return 0;
  return Number.isSafeInteger(reply.completedFullRebuildCount) && reply.completedFullRebuildCount > 0
    ? reply.completedFullRebuildCount
    : (reply.journalFullRebuild === true ? 1 : 0);
}

function localStampCompletedMetadata(reply) {
  if (!reply || !reply.completedTick || typeof reply.completedTick !== 'object') return reply;
  if (!Number.isSafeInteger(reply.completedTickCount) || reply.completedTickCount <= 0) {
    reply.completedTickCount = 1;
  }
  if (reply.journalFullRebuild === true) {
    if (!Number.isSafeInteger(reply.journalFullRebuildStart)) {
      reply.journalFullRebuildStart = Number.isSafeInteger(reply.journalStart)
        ? reply.journalStart : reply.completedTick.journalStart;
    }
    if (!Number.isSafeInteger(reply.completedFullRebuildCount)
      || reply.completedFullRebuildCount <= 0) {
      reply.completedFullRebuildCount = 1;
    }
  }
  return reply;
}

function localMergeReply(previous, next) {
  if (!previous) return next;
  const capacity = localReplyBlockedSpans.get(previous);
  if (capacity) capacity.exact = false;
  if (previous.lifecycleGeneration !== next?.lifecycleGeneration || previous.journalValid !== true
    || next?.journalValid !== true || next.orderedJournalRange === false) {
    previous.orderedJournalRange = false;
  }
  const previousCompletedCount = localCompletedTickCount(previous);
  const nextCompletedCount = localCompletedTickCount(next);
  const previousFullCount = localCompletedFullRebuildCount(previous);
  const nextFullCount = localCompletedFullRebuildCount(next);
  const previousFullStart = Number.isSafeInteger(previous.journalFullRebuildStart)
    ? previous.journalFullRebuildStart
    : (previous.journalFullRebuild === true ? previous.journalStart : null);
  const nextFullStart = Number.isSafeInteger(next?.journalFullRebuildStart)
    ? next.journalFullRebuildStart
    : (next?.journalFullRebuild === true ? next.journalStart : null);
  const previousRebuildGeneration = Number.isSafeInteger(previous.journalRebuildGeneration)
    ? previous.journalRebuildGeneration : 0;
  const nextRebuildGeneration = Number.isSafeInteger(next?.journalRebuildGeneration)
    ? next.journalRebuildGeneration : 0;
  for (const key of LOCAL_DURABLE_KEYS) {
    let incoming = next && Array.isArray(next[key]) ? next[key] : null;
    if (!incoming || incoming.length === 0) continue;
    if (key === 'events') {
      // Ambient contact sparks are presentation-only on the main lane and are already
      // dropped there after 250 ms. When ACK pressure folds several seconds into one
      // retained reply, keeping them anyway only spends encode/decode/scan time ahead of
      // the kills and receipts behind them. Worker-side gameplay consumed the emit already.
      incoming = incoming.filter((event) => event?.t !== 'physics:impact'
        || event.p?.playerInvolved === true || !Number.isFinite(event?.s) || !Number.isFinite(next?.simTime)
        || (next.simTime - event.s) * 1000 < 250);
      if (!incoming.length) continue;
    }
    if (!Array.isArray(previous[key])) previous[key] = [];
    previous[key].push(...incoming);
  }
  if (Number.isSafeInteger(next?.inputPublishCount)) {
    previous.inputPublishCount = (previous.inputPublishCount || 0) + next.inputPublishCount;
  }
  localMergeAuxRows(previous, next);
  // Drop the oldest background impact effects first. The sim already consumed
  // them, but the main bus still needs save/run lifecycle events and player hits.
  if (Array.isArray(previous.events) && previous.events.length) {
    const events = previous.events;
    const nowSim = Number.isFinite(next?.simTime) ? next.simTime : previous.simTime;
    let write = 0;
    for (const event of events) {
      const staleAmbientImpact = event?.t === 'physics:impact'
        && event.p?.playerInvolved !== true && Number.isFinite(event?.s) && Number.isFinite(nowSim)
        && (nowSim - event.s) * 1000 >= 250;
      if (!staleAmbientImpact) events[write++] = event;
    }
    localClock.shedEventCount += events.length - write;
    events.length = write;
  }
  if (Array.isArray(previous.events) && previous.events.length > LOCAL_EVENT_RETAIN_LIMIT) {
    const events = previous.events;
    let remaining = events.length - LOCAL_EVENT_RETAIN_LIMIT;
    let write = 0;
    for (const event of events) {
      if (remaining > 0 && event?.t === 'physics:impact'
        && event.p?.playerInvolved !== true) {
        remaining -= 1;
      } else {
        events[write++] = event;
      }
    }
    localClock.shedEventCount += events.length - write;
    events.length = write;
  }
  if (Array.isArray(previous.inputPublishes) && previous.inputPublishes.length > LOCAL_INPUT_PUBLISH_RETAIN_LIMIT) {
    const shed = previous.inputPublishes.length - LOCAL_INPUT_PUBLISH_RETAIN_LIMIT;
    previous.inputPublishes.splice(0, shed);
    localClock.shedInputPublishCount = (localClock.shedInputPublishCount || 0) + shed;
  }
  for (const key of LOCAL_LATEST_KEYS) localMergeLatestRows(previous, next, key);
  const previousFullRebuild = previous.journalFullRebuild === true;
  const nextFullRebuild = next?.journalFullRebuild === true;
  const previousSegments = localReplySegments(previous);
  const previousHasPack = previousSegments.length > 0;
  const nextPack = next && next.pack;
  const nextHasPack = localPackIsNonEmpty(nextPack);
  let retainedStart = Number.isSafeInteger(previous.journalStart) ? previous.journalStart : null;
  let retainedEnd = Number.isSafeInteger(previous.journalEnd) ? previous.journalEnd : null;
  let retainedRange = false;

  // Packs are the only replaceable payload that needs special treatment. A
  // contiguous append keeps every spawn/destroy/transform/visual record in
  // sequence, so the main journal can apply one incremental range and ACK its
  // exact end. A gap or bounded-cap overflow falls back to the existing full
  // rebuild path on the next worker tick.
  if (nextHasPack && !nextFullRebuild) {
    if (!previousHasPack) {
      previous.pack = nextPack;
      previous.journalStart = nextPack.start;
      previous.journalEnd = nextPack.end;
      retainedStart = nextPack.start;
      retainedEnd = nextPack.end;
      retainedRange = true;
    } else if (localCanAppendPack(previousSegments, nextPack)) {
      const mergedSegments = previousSegments.slice();
      mergedSegments.push(nextPack);
      localReplyPackSegments.set(previous, mergedSegments);
      retainedStart = mergedSegments[0].start;
      retainedEnd = mergedSegments[mergedSegments.length - 1].end;
      previous.journalStart = retainedStart;
      previous.journalEnd = retainedEnd;
      retainedRange = true;
    } else {
      localDropReplySegments(previousSegments);
      localReplyPackSegments.delete(previous);
      previous.pack = nextPack;
      previous.journalStart = nextPack.start;
      previous.journalEnd = nextPack.end;
      retainedStart = nextPack.start;
      retainedEnd = nextPack.end;
      // Do not publish a latest-only range as incremental. If this merge was
      // already the publish turn (rather than an outstanding ACK), hold the
      // reply until the next tick can carry a real journalRebuild command.
      localReplyNeedsRebuild.add(previous);
      retainedRange = true;
    }
  } else if (nextFullRebuild) {
    localDropReplySegments(previousSegments);
    localReplyPackSegments.delete(previous);
    localReplyNeedsRebuild.delete(previous);
    previous.pack = nextPack;
    if (nextPack && Number.isSafeInteger(nextPack.start) && Number.isSafeInteger(nextPack.end)) {
      previous.journalStart = nextPack.start;
      previous.journalEnd = nextPack.end;
      retainedStart = nextPack.start;
      retainedEnd = nextPack.end;
      retainedRange = true;
    } else {
      if (Number.isSafeInteger(next?.journalStart)) previous.journalStart = next.journalStart;
      if (Number.isSafeInteger(next?.journalEnd)) previous.journalEnd = next.journalEnd;
      retainedStart = Number.isSafeInteger(previous.journalStart) ? previous.journalStart : null;
      retainedEnd = Number.isSafeInteger(previous.journalEnd) ? previous.journalEnd : null;
      retainedRange = retainedStart !== null && retainedEnd !== null;
    }
  } else if (previousHasPack) {
    retainedStart = previousSegments[0].start;
    retainedEnd = previousSegments[previousSegments.length - 1].end;
    retainedRange = true;
  }

  // State markers follow the newest authoritative reply. `pack` and its range
  // are handled above so the marker still spans the retained contiguous range.
  for (const key of [
    'tick', 'arrivalNs', 'journalRebuildGeneration', 'journalValid',
    'stateTick', 'simTime',
    'workMs', 'packMs', 'boundaryMs', 'domainDiffMs', 'domainShipBytes',
    'sendNs', 'clockAccumulator', 'clockDiagnostics',
    'weaponVfxProjectiles', 'timeEffectsSnapshot',
  ]) {
    if (next && next[key] !== undefined) previous[key] = next[key];
  }
  // The key list above intentionally excludes completedTick/pack/range. Keep
  // the latest tick attribution, but widen its journal span to the merged
  // range so presentation can consume and ACK every retained record.
  if (next && next.completedTick !== undefined) {
    previous.completedTick = next.completedTick && typeof next.completedTick === 'object'
      ? { ...next.completedTick } : next.completedTick;
  }
  if (retainedRange && previous.completedTick && typeof previous.completedTick === 'object') {
    previous.completedTick.journalStart = retainedStart;
    previous.completedTick.journalEnd = retainedEnd;
  }
  previous.journalFullRebuild = previousFullRebuild || nextFullRebuild;
  if (previous.journalFullRebuild) {
    previous.journalFullRebuildStart = nextFullRebuild
      ? (nextFullStart ?? retainedStart)
      : (previousFullStart ?? retainedStart);
    previous.completedFullRebuildCount = previousFullCount + nextFullCount;
  } else {
    previous.journalFullRebuildStart = null;
    previous.completedFullRebuildCount = 0;
  }
  previous.journalRebuildGeneration = Math.max(previousRebuildGeneration, nextRebuildGeneration);
  if (previousCompletedCount + nextCompletedCount > 0) {
    previous.completedTickCount = previousCompletedCount + nextCompletedCount;
  }
  previous.commandSequence = Math.max(
    Number.isSafeInteger(previous.commandSequence) ? previous.commandSequence : 0,
    Number.isSafeInteger(next?.commandSequence) ? next.commandSequence : 0,
  );
  previous.clockSequence = next?.clockSequence || previous.clockSequence;
  previous.kind = next?.kind || previous.kind;
  previous.seq = next?.seq || previous.seq;
  return previous;
}

function localSetBackpressure(value) {
  const next = value === true;
  if (next && !localClock.backpressured) {
    localClock.backpressureEpisodes++;
    localClock.backpressureSinceMs = localNowMs();
  } else if (!next && localClock.backpressured) {
    localClock.backpressureTotalMs += Math.max(0, localNowMs() - localClock.backpressureSinceMs);
    localClock.backpressureSinceMs = 0;
  }
  localClock.backpressured = next;
}

function localRefreshDurablePressure() {
  localClock.durableCount = localDurableCount(localClock.latestReply);
  localSetBackpressure(localClock.durableCount >= LOCAL_DURABLE_LIMIT);
  const diagnostics = localClock.latestReply?.clockDiagnostics;
  if (diagnostics) {
    diagnostics.backpressured = localClock.backpressured;
    diagnostics.retainedRows = localClock.durableCount;
    diagnostics.retainedVitals = localLatestRowCount(localClock.latestReply, 'entityVitals');
    diagnostics.retainedDomainUpdates = localLatestRowCount(localClock.latestReply, 'domainUpdates');
    diagnostics.backpressureEpisodes = localClock.backpressureEpisodes;
  }
}

// An active ACK is already a presentation boundary. If the worker accumulated
// a contiguous latest reply while the previous one was in flight, publish that
// retained reply now instead of waiting for another timer wake. A journal gap
// or rebuild marker must stay on the existing authoritative rebuild/tick path;
// publishing one of those ranges directly would make the main journal lose
// records. The returned action is kept pure so the wire fixture can exercise
// the same safety decision without a wall-clock dependency.
function localAckReplyAction(reply, {
  ackJournalEnd = 0,
  orderedPostedEnd = null,
  active = false,
  scale = 0,
  needsRebuild = false,
} = {}) {
  if (!reply || !active || !(scale > 0)) return 'schedule';
  // A dense retained reply is still contiguous and ordered: publish it. Only a real gap or a
  // bounded-merge overflow needs the rebuild path.
  if (needsRebuild) return 'schedule-rebuild';
  if (Number.isSafeInteger(reply.journalStart) && reply.journalStart > ackJournalEnd
    && reply.journalStart !== orderedPostedEnd) {
    // The retained window starts past the last applied-watermark ack: the
    // previous publish is still mid-apply on main (a paced visit spreads a
    // dense range over several presents). That is ordinary backpressure, not
    // a dropped hole — genuine drops are already flagged by needsRebuild or
    // the merge cap. Keep retaining; rebuilds issued here self-amplify (each
    // full republish congests the wire further and re-arms this check).
    return 'schedule';
  }
  return 'publish';
}

async function publishRetainedReplyAfterAck(ackJournalEnd) {
  const reply = localClock.latestReply;
  // The standard reply stream is FIFO. A contiguous retained range can follow
  // the last posted range while main is still applying earlier replies.
  let orderedPostedEnd = null;
  if (!sabEnv && reply?.journalValid === true && !reply.journalFullRebuild && reply.orderedJournalRange !== false
    && reply.lifecycleGeneration === localClock.lifecycleGeneration) {
    orderedPostedEnd = ackJournalEnd;
    for (const sequence of localClock.unackedSequences) {
      const range = localClock.postedJournalRanges.get(sequence);
      if (!range || range.lifecycle !== reply.lifecycleGeneration || range.start !== orderedPostedEnd) {
        orderedPostedEnd = null;
        break;
      }
      orderedPostedEnd = range.end;
    }
  }
  const action = localAckReplyAction(reply, {
    ackJournalEnd,
    orderedPostedEnd,
    active: localClock.active,
    scale: localClock.scale,
    needsRebuild: localClock.needsRebuildOnSend || localReplyNeedsRebuild.has(reply),
  });
  if (action !== 'publish') {
    if (reply && action === 'schedule-rebuild') localClock.needsRebuildOnSend = true;
    return false;
  }
  return publishLocalReply(reply);
}

function postTickLikeReply(reply, envelope = sabEnv, waitForCapacity = true) {
  const tables = localReplyLatestRows.get(reply);
  const outgoing = tables ? { ...reply } : reply;
  if (tables) {
    for (const [key, rows] of tables) outgoing[key] = Array.from(rows.values());
  }
  outgoing.sendNs = Number(nowNs());
  if (envelope) {
    const budget = envelope.layout.replyPayloadBytes * envelope.reply.cells.length;
    const { msg: wire, binTail } = encodeReplyForSab(outgoing, budget, { borrowColumns: true });
    const post = waitForCapacity ? sabEnvelopePostReply : sabEnvelopeTryPostReply;
    const result = post(envelope, wire, SAB_ENV_KIND.TICK_DONE, binTail);
    if (typeof result !== 'number') return result;
  } else {
    const transfers = [];
    if (outgoing.pack) {
      for (const col of [outgoing.pack.scalars, outgoing.pack.kinds, outgoing.pack.typeIndex]) {
        if (col && col.byteLength
          && !(typeof SharedArrayBuffer === 'function' && col.buffer instanceof SharedArrayBuffer)) {
          transfers.push(col.buffer);
        }
      }
    }
    self.postMessage(outgoing, transfers);
  }
  if (tables) localReplyLatestRows.delete(reply);
  return true;
}

function localDisarmStaleAckWatchdog() {
  const watchdog = localClock.ackWatchdog;
  if (watchdog === null) return;
  localClock.ackWatchdog = null;
  clearTimeout(watchdog.timer);
}

function localRecoverStaleAck(watchdog) {
  if (localClock.ackWatchdog !== watchdog) return;
  localDisarmStaleAckWatchdog();
  if (localClock.stopped || !localClock.unackedSequences.length) return;
  if (localClock.unackedSequences[0] !== watchdog.clockSequence) {
    // The head moved without a re-arm: watch the new head instead of going quiet. A silent
    // return here left credits held for good.
    localArmStaleAckWatchdog(localClock.unackedSequences[0]);
    return;
  }
  // Free the credits. The channel is FIFO: every posted range still arrives in order, so the
  // next publish stays incremental. (A full rebuild here was the old 'blip'.) The SAB envelope
  // ring, which can genuinely refuse a post, folds instead of parking (publishLocalReply).
  localClock.unackedSequences.length = 0;
  localClock.postedJournalRanges.clear();
  localClock.sentAwaitingAck = false;
  localClock.staleAckRecoveries++;
  localSetBackpressure(false);
  if (localClock.latestReply && (!localClock.active || localClock.scale <= 0 || continueAdmissionHeld())) {
    // The clock is idle (loading, paused): no tick will come to carry the retained reply, and it
    // may hold the very RPC ack main is waiting on (a new game's boot). Publish it now, in order.
    // Measured 2026-11-21: a Swarm "Run it again" sat on "Getting the ship ready" for minutes.
    chain = chain.then(() => runLocalClockTick(true)).catch((error) => {
      postErrorToMain({ kind: 'error', message: error?.message || String(error), stack: error?.stack || null });
    });
    return;
  }
  scheduleLocalClock();
}

function localArmStaleAckWatchdog(clockSequence) {
  localDisarmStaleAckWatchdog();
  const watchdog = { clockSequence, deadlineMs: localNowMs() + LOCAL_STALE_ACK_MS, timer: null };
  localClock.ackWatchdog = watchdog;
  watchdog.timer = setTimeout(() => localRecoverStaleAck(watchdog), LOCAL_STALE_ACK_MS);
}

function localJournalRebuildEnvelope() {
  return {
    t: 'rpc',
    seq: ++localClock.commandSequence,
    p: { id: `local-clock-rebuild-${localClock.commandSequence}`, op: 'journalRebuild', payload: {} },
  };
}

function localReplyCapacityBlocked(reply, envelope) {
  if (!envelope) return false;
  const capacity = localReplyBlockedSpans.get(reply);
  let span = 1;
  if (capacity?.envelope === envelope && capacity.generation === localClock.lifecycleGeneration) {
    span = capacity.span;
    if (!capacity.exact) {
      // A merged reply can lose latest rows or replace its pack. Only wait on
      // the minimum span still proven by its current binary tail.
      const segments = localReplyPackSegments.get(reply);
      const pack = reply.pack;
      let tailBytes = 0;
      if (segments?.length > 1) {
        for (const segment of segments) tailBytes += segment.count * (LOCAL_JOURNAL_SCALAR_STRIDE * 8 + 3);
      } else if (pack && pack.sab !== true) {
        tailBytes = pack.scalars.byteLength + pack.kinds.byteLength + pack.typeIndex.byteLength;
      }
      span = Math.min(span, Math.max(1, Math.ceil(tailBytes / envelope.layout.replyPayloadBytes)));
    }
  }
  return !sabEnvelopeReplyHasCapacity(envelope, span);
}

async function publishLocalReply(reply, envelope = sabEnv) {
  if (localClock.stopped) return false;
  const sequence = localClock.replySequence + 1;
  let posted = false;
  try {
    // Skip preparation while the known span is still blocked. The writer
    // checks the exact span before copying any prepared bytes.
    if (!localReplyCapacityBlocked(reply, envelope)) {
      localMaterializePack(reply);
      reply.kind = 'clockTick';
      reply.clockSequence = sequence;
      reply.seq = `clock-${sequence}`;
      posted = postTickLikeReply(reply, envelope, false);
    }
  } catch (error) {
    // A refused post never earned a credit. Preserve the unsent owner for shutdown
    // and let the existing error path close this lane instead of retrying it.
    localClock.latestReply = reply;
    localClock.active = false;
    localClock.stopped = true;
    cancelLocalClockWake();
    localDisarmStaleAckWatchdog();
    localRefreshDurablePressure();
    throw error;
  }
  if (posted !== true) {
    // Retain this owner and its credit for the next ACK or clock tick.
    if (posted?.requiredCells > 1) {
      localReplyBlockedSpans.set(reply, {
        envelope, span: posted.requiredCells, generation: localClock.lifecycleGeneration, exact: true,
      });
    }
    localClock.latestReply = reply;
    localClock.replyRingFolds = (localClock.replyRingFolds || 0) + 1;
    localRefreshDurablePressure();
    return false;
  }
  localReplyBlockedSpans.delete(reply);
  localClock.replySequence = sequence;
  localReplyNeedsRebuild.delete(reply);
  localClock.unackedSequences.push(sequence);
  localClock.sentAwaitingAck = true;
  localClock.sentClockSequence = sequence;
  localClock.sentJournalEnd = Number.isSafeInteger(reply.journalEnd) ? reply.journalEnd : 0;
  localClock.latestReply = null;
  localClock.durableCount = 0;
  localSetBackpressure(false);
  if (!envelope && reply.journalValid === true && !reply.journalFullRebuild && reply.orderedJournalRange !== false
    && Number.isSafeInteger(reply.journalStart) && Number.isSafeInteger(reply.journalEnd)
    && reply.journalEnd >= reply.journalStart) {
    localClock.postedJournalRanges.set(sequence, {
      lifecycle: reply.lifecycleGeneration, start: reply.journalStart, end: reply.journalEnd,
    });
  }
  if (localClock.unackedSequences.length === 1) localArmStaleAckWatchdog(sequence);
  return true;
}

// ---- PERF-02 windowed lane accounting --------------------------------------
// One bounded sample set per window: directive work and post-step projection costs,
// legacy batch means, and measured timer-wake gaps. The live runtime retains
// individual completed steps for the same window. At
// rotation the window publishes one flat scalar row on clockDiagnostics so the
// main lane can attribute a slow sim/wall to step cost, the heartbeat hold, or
// the catch-up cap without a trace or a behavior change.
const localPerf = {
  windowStartMs: 0,
  windowIndex: 0,
  workMs: [],
  projectionMs: [],
  stepMs: [],
  wakeGapMs: [],
  marks: null,
  lastWindow: null,
};

function localPerfPercentile(samples, p) {
  if (!samples.length) return null;
  const sorted = samples.slice().sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)];
}

const localPerfRound = (value) => (Number.isFinite(value) ? Math.round(value * 100) / 100 : null);

function localPerfMark() {
  return {
    steps: localClock.stepCount,
    owedTicks: localClock.owedTicks,
    shed: localClock.shedStepCount,
    deferred: localClock.budgetDeferredStepCount,
    fires: localClock.timerFires,
    directives: localClock.directiveTick,
    backpressureMs: localClock.backpressureTotalMs,
    staleAckRecoveries: localClock.staleAckRecoveries,
  };
}

function markAuthorityPhase(name, detail) {
  try {
    performance.mark(name, { detail });
    performance.clearMarks(name);
  } catch (_) { /* Optional trace support. */ }
}

function localPerfSample(reply, elapsedMs, timerTurn) {
  if (timerTurn && Number.isFinite(elapsedMs)
    && localPerf.wakeGapMs.length < LOCAL_PERF_SAMPLE_LIMIT) {
    localPerf.wakeGapMs.push(elapsedMs);
  }
  if (reply && Number.isFinite(reply.workMs) && localPerf.workMs.length < LOCAL_PERF_SAMPLE_LIMIT) {
    localPerf.workMs.push(reply.workMs);
  }
  if (Number.isFinite(reply?.packMs) && Number.isFinite(reply?.tailMs)
    && localPerf.projectionMs.length < LOCAL_PERF_SAMPLE_LIMIT) {
    localPerf.projectionMs.push(reply.packMs + Math.max(0, reply.tailMs));
  }
  const executed = Number.isSafeInteger(reply?.stepsExecuted) ? reply.stepsExecuted : 0;
  if (executed > 0 && Number.isFinite(reply.stepsMs)
    && localPerf.stepMs.length < LOCAL_PERF_SAMPLE_LIMIT) {
    localPerf.stepMs.push(reply.stepsMs / executed);
  }
}

function localPerfRotate(now) {
  if (!localPerf.marks) {
    localPerf.windowStartMs = now;
    localPerf.marks = localPerfMark();
    return;
  }
  if (now - localPerf.windowStartMs < LOCAL_PERF_WINDOW_MS) return;
  const start = localPerf.marks;
  const end = localPerfMark();
  const flight = flightStepDiagnostics({ fromMs: localPerf.windowStartMs, toMs: now });
  localPerf.lastWindow = {
    index: ++localPerf.windowIndex,
    timeOriginMs: Number.isFinite(globalThis.performance?.timeOrigin) ? globalThis.performance.timeOrigin : 0,
    startedAtMs: Math.round(localPerf.windowStartMs),
    endedAtMs: Math.round(now),
    wallMs: Math.round(now - localPerf.windowStartMs),
    timerFires: end.fires - start.fires,
    directives: end.directives - start.directives,
    steps: end.steps - start.steps,
    owedTicks: localPerfRound(end.owedTicks - start.owedTicks),
    shedSteps: end.shed - start.shed,
    budgetDeferredSteps: end.deferred - start.deferred,
    backpressureMs: Math.round(end.backpressureMs - start.backpressureMs),
    staleAckRecoveries: end.staleAckRecoveries - start.staleAckRecoveries,
    samples: localPerf.workMs.length,
    workMsP50: localPerfRound(localPerfPercentile(localPerf.workMs, 0.5)),
    workMsP95: localPerfRound(localPerfPercentile(localPerf.workMs, 0.95)),
    stepMsP50: localPerfRound(localPerfPercentile(localPerf.stepMs, 0.5)),
    stepMsP95: localPerfRound(localPerfPercentile(localPerf.stepMs, 0.95)),
    projectionSamples: localPerf.projectionMs.length,
    projectionMsP95: localPerfRound(localPerfPercentile(localPerf.projectionMs, 0.95)),
    completeStepSamples: flight?.completeStepSamples ?? null,
    completeStepMsP50: localPerfRound(flight?.completeStepMsP50),
    completeStepMsP95: localPerfRound(flight?.completeStepMsP95),
    completeStepMsP99: flight?.completeStepMsP99 ?? null,
    completeStepMsMax: localPerfRound(flight?.completeStepMsMax),
    completeStepBudgetMs: flight?.completeStepBudgetMs ?? null,
    completeStepOverBudget: flight?.completeStepOverBudget ?? null,
    unpublishedSteps: flight?.unpublishedSteps ?? null,
    keepaliveSamples: flight?.keepaliveSamples ?? null,
    keepaliveMsP95: localPerfRound(flight?.keepaliveMsP95),
    timingSampleLimit: flight?.timingSampleLimit ?? null,
    timingWindowTruncated: flight?.timingWindowTruncated ?? null,
    wakeGapMsP50: localPerfRound(localPerfPercentile(localPerf.wakeGapMs, 0.5)),
    wakeGapMsP95: localPerfRound(localPerfPercentile(localPerf.wakeGapMs, 0.95)),
  };
  localPerf.marks = end;
  localPerf.windowStartMs = now;
  localPerf.workMs.length = 0;
  localPerf.projectionMs.length = 0;
  localPerf.stepMs.length = 0;
  localPerf.wakeGapMs.length = 0;
}

async function runLocalClockTick(force = false, explicitSteps = 0, publishReply = true, continueAdmissionReady = null) {
  if (!localClock.enabled || localClock.stopped) return;
  // The injected stall is part of this tick's wall cost: it elapses BEFORE the elapsed
  // interval is measured, so the accumulator owes the blocked time and the existing
  // catch-up/shed policy sees exactly what a heavy step produces.
  runInjectedStall();
  const now = localNowMs();
  const hasExplicit = Number.isSafeInteger(explicitSteps) && explicitSteps > 0;
  const elapsedMs = localClock.anchorMs > 0 ? Math.max(0, now - localClock.anchorMs) : 0;
  // NO-FREEZE: the world's clock never waits for the screen. A dense retained reply or a late
  // ACK never stops stepping; the retained reply keeps merging (bounded below) and poses
  // reach the picture through the shared pose table.
  localClock.anchorMs = now;

  let steps = 0;
  let shedSteps = 0;
  const hasExplicitSteps = continueAdmissionReady == null && Number.isSafeInteger(explicitSteps) && explicitSteps > 0;
  if (hasExplicitSteps) {
    steps = Math.min(LOCAL_MAX_STEPS, explicitSteps);
  } else if (continueAdmissionReady == null && localClock.active && localClock.scale > 0 && !continueAdmissionHeld()) {
    accrueLocalClockElapsed(elapsedMs);
    // Hard cap only: a spike longer than the cap is one honest pause, never a replayed backlog.
    if (localClock.accumulator > LOCAL_MAX_DEBT_SECONDS) {
      shedSteps = Math.max(0, Math.ceil(
        (localClock.accumulator - LOCAL_MAX_DEBT_SECONDS) / LOCAL_FIXED_DT - 1e-9,
      ));
      localClock.accumulator -= shedSteps * LOCAL_FIXED_DT;
    }
    // Lean runs free: up to LOCAL_MAX_STEPS catch-up steps per wake (still inside the work budget).
    // Legacy keeps its two-step batches.
    const catchUpCap = lean.enabled ? LOCAL_MAX_STEPS : 2;
    while (localClock.accumulator + 1e-12 >= LOCAL_FIXED_DT && steps < catchUpCap) {
      localClock.accumulator -= LOCAL_FIXED_DT;
      steps++;
    }
    if (localClock.accumulator < 1e-12) {
      localClock.accumulator = 0;
    }
  }

  localClock.stepCount += steps;
  localClock.shedStepCount += shedSteps;

  const commands = localClock.pendingCommands.splice(0);
  const commandSequence = localClock.pendingCommandSequence;
  localClock.pendingCommandSequence = 0;
  const coalescedForPublish = localClock.needsRebuildOnSend;
  if (coalescedForPublish) commands.push(localJournalRebuildEnvelope());
  const mainAckJournalEnd = lean.enabled ? 0 : localClock.pendingAckJournalEnd;
  localClock.pendingAckJournalEnd = 0;
  const needsReply = force || steps > 0 || commands.length > 0 || mainAckJournalEnd > 0 || continueAdmissionReady != null;
  if (!needsReply) return;
  // Lean trims its own journal: everything up to the last turn's end already went out on the ring.
  const ackJournalEnd = lean.enabled
    ? (lean.journalEnd > lean.ackedJournalEnd ? lean.journalEnd : 0)
    : mainAckJournalEnd;
  if (lean.enabled) lean.boundaries.length = 0;

  // NO-FREEZE world speed (allocation): the reliable read-model detail (entity vitals walk and
  // the domain diff) is the largest per-directive allocator (~180 KB/step measured). Both are
  // shadow/diff based, so building them at most every LOCAL_DETAIL_INTERVAL_MS defers changes
  // without losing any; motion and the player's dials ride the pose table every step. Any
  // directive that carries commands, explicit steps, or runs paused builds them at once.
  const detailNow = localNowMs();
  const commandsNeedDetail = commands.length > 0
    && (localClock.detailEveryCommand === true || localCommandsNeedDetail(commands));
  const detailDue = detailNow - (localClock.lastDetailAtMs || 0) >= LOCAL_DETAIL_INTERVAL_MS;
  const replyDetail = force || hasExplicitSteps || commandsNeedDetail || !(localClock.scale > 0) || detailDue;
  if (replyDetail) {
    localClock.lastDetailAtMs = detailNow;
    localClock.detailDirectives += 1;
    if (commandsNeedDetail && !detailDue && !force && !hasExplicitSteps) localClock.detailForcedByCommands += 1;
  } else if (commands.length > 0) {
    // Before 2026-11-23 these hand-only batches built the full detail too.
    localClock.detailSkippedHandOnly += 1;
  }
  const vitalsMode = force || hasExplicitSteps || commandsNeedDetail || !(localClock.scale > 0)
    ? 'full' : steps > 0 ? 'scheduled' : 'none';
  const markStart = localClock.directiveMarks ? localNowMs() : 0;
  const directive = {
    kind: 'tick',
    seq: `local-directive-${++localClock.directiveTick}`,
    tick: localClock.directiveTick,
    steps,
    workBudgetMs: hasExplicitSteps ? undefined : LOCAL_WORK_BUDGET_MS,
    replyDetail,
    vitalsMode,
    commands,
    ackJournalEnd,
    generation: localClock.lifecycleGeneration,
    admissionGeneration: requestedDrawAdmission,
  };
  const traceTurn = localClock.directiveMarks && steps > 0;
  const traceId = localClock.directiveTick;
  if (traceTurn) markAuthorityPhase('sf.authority.open.begin', { turn: traceId, steps, detail: replyDetail });
  const turn = await openSimulationTurn(directive);
  if (lean.enabled && ackJournalEnd > 0) lean.ackedJournalEnd = ackJournalEnd;
  if (traceTurn) markAuthorityPhase('sf.authority.step.begin', { turn: traceId });
  await advanceSimulationTurn(turn);
  if (traceTurn) markAuthorityPhase('sf.authority.project.begin', { turn: traceId, tick: host.state?.tick });
  applyContinueAdmissionReady(continueAdmissionReady, 'clockCommand', true);
  postFlightActionReceipts();
  let reply = projectSimulationTurn(turn);
  if (traceTurn) markAuthorityPhase('sf.authority.project.end', { turn: traceId, executed: reply.stepsExecuted });
  // Retained replies merge domain rows by path. Keep the input source
  // generation with each row even when the surrounding reply is older.
  let hasInputDomainUpdates = false;
  for (const row of reply.domainUpdates || []) {
    const root = row.segs[0];
    if (root === 'input' || root.startsWith('input.')) {
      row.inputGeneration = reply.lifecycleGeneration;
      hasInputDomainUpdates = true;
    }
  }
  // Probe-only (init directiveMarks): one user-timing measure per directive so a DevTools trace can
  // name the worst steps (and the compile/GC/CPU time inside them). Cleared at once: no buffer.
  if (localClock.directiveMarks && typeof performance !== 'undefined' && typeof performance.measure === 'function') {
    try { performance.measure('sf-directive', { start: markStart, end: localNowMs(), detail: { steps } }); performance.clearMeasures('sf-directive'); } catch (_) { /* optional */ }
  }
  postPoseTableTransfer();
  // NO-FREEZE step 4: the per-frame camera/time-effects envelopes are latest-wins state. Their
  // receipts are read by nobody on the main lane; never let them become durable reply rows.
  if (Array.isArray(reply.commandAcks) && reply.commandAcks.length) {
    const kept = reply.commandAcks.filter((ack) => ack && ack.t !== 'camera' && ack.t !== 'timeEffects');
    reply.commandAcks = kept.length ? kept : undefined;
  }
  if (localClock.forcePadRows > 0) {
    reply.probePad = new Array(localClock.forcePadRows).fill(0);
  }
  localClock.trimmedJournalEnd = Math.max(localClock.trimmedJournalEnd, ackJournalEnd);
  if (localClock.pendingAckJournalEnd <= localClock.trimmedJournalEnd) localClock.pendingAckJournalEnd = 0;
  // A budget limit is a yield between steps. Restore the part of the reserved
  // debt that did not execute. The next turn still applies the normal debt cap.
  const executed = Number.isSafeInteger(reply.stepsExecuted) ? reply.stepsExecuted : steps;
  if (executed < steps) {
    const deferred = steps - executed;
    localClock.stepCount -= deferred;
    if (!hasExplicitSteps && !continueAdmissionHeld()) {
      localClock.accumulator += deferred * LOCAL_FIXED_DT;
      localClock.budgetDeferredStepCount += deferred;
    }
  }
  if (continueAdmissionHeld()) resetLocalClockTiming();
  if (!hasExplicitSteps && !force && localClock.active && localClock.scale > 0 && !continueAdmissionHeld()) {
    noteLocalLongGap(elapsedMs, now);
  }
  localClock.lastWorkMs = Number.isFinite(reply.workMs) ? reply.workMs : 0;
  refreshLocalClockScale();
  localPerfSample(reply, elapsedMs, !force && !hasExplicitSteps);
  // Only advance the watermark after tick() returns. A thrown authoritative
  // batch must never look consumed to the main lane.
  if (commandSequence > localClock.appliedCommandSequence) {
    localClock.appliedCommandSequence = commandSequence;
  }
  reply.kind = 'clockTick';
  reply.clockAccumulator = localClock.accumulator;
  reply.commandSequence = localClock.appliedCommandSequence;
  reply.clockShedSteps = shedSteps;
  // Keep this bounded diagnostic block on every published local-clock reply.
  // It is intentionally scalar-only so a stuck loading route can distinguish
  // an inactive/scale-zero clock from transport churn without retaining a
  // per-tick history or changing simulation state.
  localPerfRotate(localNowMs());
  reply.clockDiagnostics = {
    active: localClock.active,
    scale: localClock.scale,
    accumulator: localClock.accumulator,
    timerPending: localClock.wake !== null,
    timerFires: localClock.timerFires,
    directiveTicks: localClock.directiveTick,
    steps: localClock.stepCount,
    shedSteps: localClock.shedStepCount,
    longGaps: localClock.longGaps.slice(),
    budgetDeferredSteps: localClock.budgetDeferredStepCount,
    detailDirectives: localClock.detailDirectives,
    detailForcedByCommands: localClock.detailForcedByCommands,
    detailSkippedHandOnly: localClock.detailSkippedHandOnly,
    commands: localClock.commandCount,
    pendingCommands: localClock.pendingCommands.length,
    appliedCommandSequence: localClock.appliedCommandSequence,
    awaitingAck: localClock.sentAwaitingAck,
    unacked: localClock.unackedSequences.length,
    shedEvents: localClock.shedEventCount || 0,
    shedInputPublishes: localClock.shedInputPublishCount || 0,
    shedCommands: localClock.shedCommandCount || 0,
    rejectedContextInputs: localClock.rejectedContextInputs || 0,
    staleAckRecoveries: localClock.staleAckRecoveries || 0,
    stallApplications: localClock.stallApplications || 0,
    stallTotalMs: localClock.stallTotalMs || 0,
    heartbeatSilences: localClock.heartbeatSilences || 0,
    heartbeatSilenceMs: Math.round(localClock.heartbeatSilenceMs || 0),
    owedTicks: localPerfRound(localClock.owedTicks),
    perfWindow: localPerf.lastWindow,
    flightStep: replyDetail ? flightStepDiagnostics() : null,
    continueAdmission: continueAdmissionDisposition,
    requiredOutcomes: replyDetail && combatDrawTransport ? { ...requiredOutcomes.getStats(),
      posted: postedOutcomeSequence, postFailures: outcomePostFailures } : null,
    poseTransferPostFailures,
    heartbeatAgeMs: localHeartbeatAgeMs(now, localWallNowMs()),
    heartbeatProductionGapMs: localClock.lastHeartbeatProductionGapMs || 0,
    heartbeatProcessingLagMs: localClock.lastHeartbeatProcessingLagMs || 0,
    backpressured: localClock.backpressured,
    backpressureEpisodes: localClock.backpressureEpisodes,
    backpressureMs: localClock.backpressureTotalMs + (localClock.backpressured
      ? Math.max(0, now - localClock.backpressureSinceMs) : 0),
  };
  localStampCompletedMetadata(reply);
  if (coalescedForPublish) reply.journalFullRebuild = true;
  if (coalescedForPublish) {
    reply.journalFullRebuildStart = Number.isSafeInteger(reply.journalStart)
      ? reply.journalStart : reply.completedTick?.journalStart;
    reply.completedFullRebuildCount = Math.max(1, localCompletedFullRebuildCount(reply));
  }
  localClock.needsRebuildOnSend = false;

  if (lean.enabled) {
    // No reply, no ACK window, no retained merge, no watchdog, no backpressure.
    // clockDiagnostics only ship on detail turns (~10 Hz): build the lean block only then.
    if (replyDetail) reply.clockDiagnostics.lean = leanDiagnostics();
    publishLeanTurn(reply, replyDetail);
    return;
  }

  // An acknowledgement can require one authoritative journal trim even while
  // the game is paused. When no coalesced presentation/durable reply is
  // waiting, that trim is an internal maintenance tick. A flight-input diff
  // must still ship because building it already advanced the worker's shadow.
  if (!publishReply && !localClock.sentAwaitingAck && !localClock.latestReply
    && !hasInputDomainUpdates
    && !localArrayLength(reply, 'events') && !localArrayLength(reply, 'storageOps')
    && !localArrayLength(reply, 'auxUpserts') && !localArrayLength(reply, 'auxRemovals')) return;

  if (localClock.unackedSequences.length >= LOCAL_MAX_UNACKED) {
    // Pipeline saturated — fold this tick into the retained reply. Merging
    // starts only once several replies are outstanding, which is what keeps
    // a mildly congested lane shipping small per-tick replies instead of
    // collapsing into a growing blob.
    localClock.latestReply = localMergeReply(localClock.latestReply, reply);
    localRefreshDurablePressure();
    // Whatever is retained now waits on an ACK: make sure something is watching for a lost one.
    if (!localClock.ackWatchdog) localArmStaleAckWatchdog(localClock.unackedSequences[0]);
  } else {
    if (localClock.latestReply) {
      localClock.latestReply = localMergeReply(localClock.latestReply, reply);
      if (coalescedForPublish) localClock.latestReply.journalFullRebuild = true;
      if (!coalescedForPublish && localReplyNeedsRebuild.has(localClock.latestReply)) {
        // A bounded merge can fail only when the outstanding range is no
        // longer safely incremental. Retain its durable payload, then let the
        // next worker tick carry the real rebuild RPC before publishing it.
        localClock.needsRebuildOnSend = true;
        // The final ACK may have freed every credit while flight is held.
        // With no autonomous wake left, run the rebuild at zero steps now.
        // Its armed rebuild flag bypasses this branch on the replacement turn.
        if (!localClock.active || localClock.scale <= 0 || continueAdmissionHeld()) {
          return runLocalClockTick(true);
        }
        return;
      }
      reply = localClock.latestReply;
    }
    await publishLocalReply(reply);
  }
}

function requestAsyncSaveReply() {
  if (!localClock.enabled || localClock.stopped || localClock.saveReplyQueued
    || (localClock.active && localClock.scale > 0 && !continueAdmissionHeld())) return;
  const generation = localClock.lifecycleGeneration;
  localClock.saveReplyQueued = true;
  let published = false;
  chain = chain.then(async () => {
    if (localClock.stopped || generation !== localClock.lifecycleGeneration
      || (localClock.active && localClock.scale > 0 && !continueAdmissionHeld()) || !hasPendingDurable()) return;
    // Force a reply, never a simulation step. The existing reply/ACK coalescer owns ordering.
    await runLocalClockTick(true);
    published = true;
  }).catch((error) => {
    postErrorToMain({ kind: 'error', message: error?.message || String(error), stack: error?.stack || null });
  }).finally(() => {
    localClock.saveReplyQueued = false;
    // Another async save may have settled after tick() drained its payload but before
    // publication finished. Recheck actual queued data; an empty ACK never re-arms this.
    if (published && generation === localClock.lifecycleGeneration && hasPendingDurable()) requestAsyncSaveReply();
  });
}

let localClockWakeChannel = null;
let localClockWakeToken = 0;

function cancelLocalClockWake() {
  const wake = localClock.wake;
  localClock.wake = null;
  if (wake && wake.timerHandle !== null) clearTimeout(wake.timerHandle);
}

function closeLocalClockWakeChannel() {
  if (localClockWakeChannel) {
    localClockWakeChannel.port1.close();
    localClockWakeChannel.port2.close();
  }
  localClockWakeChannel = null;
}

function postLocalClockWake(wake) {
  try {
    if (!localClockWakeChannel) {
      localClockWakeChannel = new MessageChannel();
      const port = localClockWakeChannel.port1;
      const receiveWake = (token) => {
        const pending = localClock.wake;
        if (pending && pending.token === token) pending.fire();
      };
      // Node's worker port can deliver the token directly. Its DOM MessageEvent
      // accessor can fail inside the simulation fixture's worker environment.
      if (typeof port.on === 'function') port.on('message', receiveWake);
      else port.onmessage = (event) => receiveWake(event.data);
    }
    wake.token = ++localClockWakeToken;
    localClockWakeChannel.port2.postMessage(wake.token);
    return true;
  } catch (_) {
    closeLocalClockWakeChannel();
    localClockWakeChannel = false;
    wake.token = 0;
    return false;
  }
}

function scheduleLocalClock() {
  if (!localClock.enabled || localClock.stopped || !localClock.active
    || localClock.scale <= 0 || localClock.wake !== null || continueAdmissionHeld()) return;
  const now = localNowMs();
  // Include authoritative work since the last batch began. If that work itself left a whole
  // tick owed, yield to one new task promptly instead of waiting another fixed interval.
  const pendingDebt = localClock.accumulator
    + localElapsedSeconds(now - localClock.anchorMs) * localClock.scale;
  const hasWholeDebt = pendingDebt + 1e-12 >= LOCAL_FIXED_DT;
  const slowPace = localClock.scale < 1;
  let delayMs = 0;
  if (!hasWholeDebt) {
    if (slowPace) {
      // Wake when the next fixed step is owed. A fixed 60 Hz wall grid would alternate
      // between single and double intervals at 0.7x and pack empty turns in between.
      delayMs = Math.ceil((LOCAL_FIXED_DT - pendingDebt) * 1000 / localClock.scale);
    } else {
      localClock.deadlineMs = nextLocalClockDeadline(localClock.deadlineMs, now);
      delayMs = Math.max(0, localClock.deadlineMs - now);
    }
  }
  // Owed ticks can use a worker task to avoid nested timer delay. The task has a
  // timer fallback and yields regularly so incoming commands can still run.
  const useTask = hasWholeDebt
    && localClock.consecutiveTaskWakes < LOCAL_MAX_CONSECUTIVE_TASK_WAKES
    && localClockWakeChannel !== false && typeof MessageChannel === 'function';
  if (useTask && localClock.tickQueued) return;
  const generation = localClock.generation;
  const lifecycleGeneration = localClock.lifecycleGeneration;
  const anchorMs = localClock.anchorMs;
  const isCurrent = () => !localClock.stopped && localClock.active && localClock.scale > 0
    && generation === localClock.generation;
  const wake = { timerHandle: null, token: 0, fire: null, dueAtMs: now + delayMs };
  wake.fire = () => {
    if (localClock.wake !== wake) return;
    cancelLocalClockWake();
    localClock.timerFires++;
    localClock.lastWakeLateMs = Math.max(0, localNowMs() - wake.dueAtMs);
    localClock.lastWakeViaTask = !!wake.token;
    if (!isCurrent()) return;
    localClock.consecutiveTaskWakes = wake.token ? localClock.consecutiveTaskWakes + 1 : 0;
    localClock.deadlineMs = nextLocalClockDeadline(localClock.deadlineMs, localNowMs());
    // Keep at most one autonomous tick queued. When the worker is busy, a
    // wake per 16.67 ms would create an unbounded promise queue and turn a
    // bounded catch-up policy into a delayed burst. The next run measures the
    // whole elapsed interval and consumes another bounded batch from its capped debt.
    if (localClock.tickQueued) return;
    localClock.tickQueued = true;
    chain = chain.then(() => {
      if (!isCurrent() || (wake.token && (anchorMs !== localClock.anchorMs
        || lifecycleGeneration !== localClock.lifecycleGeneration))) return;
      return runLocalClockTick(false);
    }).catch((error) => {
      localClock.active = false;
      postErrorToMain({ kind: 'error', message: error?.message || String(error), stack: error?.stack || null });
    }).finally(() => {
      localClock.tickQueued = false;
      scheduleLocalClock();
    });
  };
  localClock.wake = wake;
  if (useTask && postLocalClockWake(wake)) {
    // A successful post only means the task was accepted. Recover if it never runs.
    wake.timerHandle = setTimeout(wake.fire, 2 * LOCAL_FIXED_DT * 1000);
  } else {
    wake.timerHandle = setTimeout(wake.fire, delayMs);
  }
}

function refreshLocalClockScale(fallback) {
  const authoritative = effectiveTimeScale();
  const next = Number.isFinite(authoritative) ? authoritative
    : Number.isFinite(fallback) ? Math.max(0, fallback) : localClock.scale;
  if (next === localClock.scale) return;
  if (next > 0 && localClock.scale > 0) {
    // Close the elapsed interval at the previous rate before starting the new one.
    // A live ramp keeps its owed steps, deadline, and heartbeat history.
    const now = localNowMs();
    if (localClock.active && localClock.anchorMs > 0 && !continueAdmissionHeld()) {
      accrueLocalClockElapsed(now - localClock.anchorMs);
    }
    if ((next < 1 || localClock.scale < 1) && localClock.wake?.dueAtMs > now) {
      cancelLocalClockWake();
    }
    localClock.anchorMs = now;
  } else {
    resetLocalClockTiming();
  }
  localClock.scale = next;
}

async function handleLocalClockControl(msg) {
  if (!localClock.enabled || localClock.stopped) return;
  if (Number.isSafeInteger(msg.lifecycleGeneration) && msg.lifecycleGeneration < localClock.lifecycleGeneration) return;
  const wasAdvancingInSameLife = msg.lifecycleGeneration === localClock.lifecycleGeneration
    && localClock.active && localClock.scale > 0 && !continueAdmissionHeld();
  acceptDrawAdmission(msg);
  localClock.generation = Number.isSafeInteger(msg.generation) ? msg.generation : localClock.generation + 1;
  advanceInputContext(msg.lifecycleGeneration);
  applyPresentationTimeEffects(msg.timeEffectsSnapshot, localClock.lifecycleGeneration);
  refreshLocalClockScale(msg.timeScale);
  localClock.active = msg.active === true;
  applyContinueAdmissionReady(msg.continueAdmissionReady, 'clockControl', localClock.active);
  resetLocalClockTiming();
  cancelLocalClockWake();
  if (wasAdvancingInSameLife && (!localClock.active || localClock.scale <= 0)
      && (localClock.pendingCommands.length > 0 || localClock.pendingCommandSequence > localClock.appliedCommandSequence)) {
    // A queued command may be waiting on the wake we just revoked.
    // Publish its applied watermark under the paused clock, with no steps.
    await runLocalClockTick(true);
  }
  if (localClock.active) scheduleLocalClock();
}

// The ACK half of a clockAck/clockCommand touches lane bookkeeping only — it
// never mutates the sim host, so it does not need the serial directive chain's
// FIFO protection. Applying it the moment the message arrives keeps the
// publish pipeline moving while a heavy tick batch owns the chain; the
// chained handler re-checks the sequence idempotently.
async function localReleaseClockAck(clockSequence, ackJournalEnd) {
  // Lean publishes nothing that waits for an ACK, and trims its own journal.
  if (lean.enabled) return false;
  // Clock replies repeat the journal end even if they carry no records. Free
  // their reply credit, but never start another paused maintenance tick for a
  // journal range already trimmed by the host.
  if (Number.isSafeInteger(ackJournalEnd) && ackJournalEnd > localClock.trimmedJournalEnd) {
    localClock.pendingAckJournalEnd = Math.max(localClock.pendingAckJournalEnd, ackJournalEnd);
  }
  if (!Number.isSafeInteger(clockSequence)) return false;
  // ACKs are cumulative: applied-watermark seq N covers every published reply
  // at or below N. Clearing only the covered prefixes frees pipeline slots;
  // a stale ACK for a superseded publish clears nothing.
  let cleared = 0;
  while (localClock.unackedSequences.length
    && localClock.unackedSequences[0] <= clockSequence) {
    localClock.postedJournalRanges.delete(localClock.unackedSequences.shift());
    cleared++;
  }
  if (!cleared) return false;
  if (localClock.unackedSequences.length === 0) {
    localClock.sentAwaitingAck = false;
    localDisarmStaleAckWatchdog();
  } else {
    // The watchdog tracks the oldest outstanding publish — re-arm on the new
    // head so a freed pipeline still catches a lost ACK for later replies.
    localArmStaleAckWatchdog(localClock.unackedSequences[0]);
  }
  const ackEnd = Number.isSafeInteger(ackJournalEnd) ? ackJournalEnd : localClock.sentJournalEnd;
  // The retained window starting past ackEnd is applied-watermark
  // backpressure (the paced visit spreads a dense range over presents), not
  // a dropped hole — arming needsRebuildOnSend here re-minted a full
  // republish on every ACK under load, which is the rebuild-storm loop.
  // True drops reach this path through localReplyNeedsRebuild instead.
  localSetBackpressure(false);
  return await publishRetainedReplyAfterAck(ackEnd);
}

function releaseLocalClockAckOnReceipt(msg) {
  if (msg.kind !== 'clockAck' && msg.kind !== 'clockCommand') return;
  if (!localClock.enabled || localClock.stopped) return;
  if (Number.isSafeInteger(msg.lifecycleGeneration)
    && msg.lifecycleGeneration !== localClock.lifecycleGeneration) return;
  // A clock publish only try-posts into the reply ring: an ACK that lands while the ring is
  // full frees its credit and the retained reply folds until cells free. Never drop it.
  const sequence = msg.kind === 'clockAck' ? msg.clockSequence : msg.ackClockSequence;
  localReleaseClockAck(sequence, msg.ackJournalEnd).catch((error) => {
    postErrorToMain({
      kind: 'error', seq: msg.seq,
      message: error && error.message ? error.message : String(error),
      stack: error && error.stack ? String(error.stack) : null,
    });
  });
}

function recoverClockCreditFromHeartbeat(msg) {
  if (!localClock.enabled || localClock.stopped
    || msg.lifecycleGeneration !== localClock.lifecycleGeneration
    || !Number.isSafeInteger(msg.clockSequence)
    || msg.clockSequence > localClock.replySequence
    || !localClock.sentAwaitingAck || msg.clockSequence < localClock.unackedSequences[0]) return;
  localReleaseClockAck(msg.clockSequence, msg.ackJournalEnd).then(scheduleLocalClock, error => {
    postErrorToMain({
      kind: 'error', message: error?.message || String(error), stack: error?.stack || null,
    });
  });
}

async function handleLocalClockAck(msg) {
  if (!localClock.enabled || localClock.stopped || lean.enabled) return;
  if (Number.isSafeInteger(msg.lifecycleGeneration)
    && msg.lifecycleGeneration !== localClock.lifecycleGeneration) return;
  // localReleaseClockAck clears whichever pipeline slots this cumulative ACK
  // covers — older-than-newest sequences still free real slots.
  const retainedReplyPublished = await localReleaseClockAck(msg.clockSequence, msg.ackJournalEnd);
  const needsImmediateMaintenance = !localClock.active || localClock.scale <= 0 || continueAdmissionHeld();
  if (localClock.latestReply && !retainedReplyPublished) {
    if (needsImmediateMaintenance) await runLocalClockTick(true);
    else scheduleLocalClock();
  } else if (localClock.pendingAckJournalEnd > 0) {
    // Consume the main-side journal cursor once without manufacturing a fresh
    // presentation reply. A paused lane therefore settles after one ACK. An
    // active lane lets its next real timer tick carry the trim, avoiding an
    // ACK-only zero-step host pack.
    if (needsImmediateMaintenance) await runLocalClockTick(true, 0, false);
    else scheduleLocalClock();
  }
  scheduleLocalClock();
}

async function handleLocalClockCommand(msg) {
  if (!localClock.enabled || localClock.stopped) return;
  if (Number.isSafeInteger(msg.lifecycleGeneration) && msg.lifecycleGeneration < localClock.lifecycleGeneration) return;
  acceptDrawAdmission(msg);
  localClock.commandCount++;
  if (Number.isSafeInteger(msg.lifecycleGeneration)) {
    if (msg.lifecycleGeneration !== localClock.lifecycleGeneration) resetLocalClockTiming();
    advanceInputContext(msg.lifecycleGeneration);
  }
  applyPresentationTimeEffects(msg.timeEffectsSnapshot, localClock.lifecycleGeneration);
  refreshLocalClockScale(msg.timeScale);
  await localReleaseClockAck(msg.ackClockSequence, msg.ackJournalEnd);
  if (Number.isSafeInteger(msg.commandSequence)) {
    localClock.pendingCommandSequence = Math.max(localClock.pendingCommandSequence, msg.commandSequence);
  }
  if (Array.isArray(msg.commands) && msg.commands.length) {
    localClock.pendingCommands.push(...msg.commands);
    if (localClock.pendingCommands.length > LOCAL_PENDING_COMMAND_LIMIT) {
      const kept = localClock.pendingCommands.filter((env) => !localCommandEnvelopeStale(env));
      localClock.shedCommandCount = (localClock.shedCommandCount || 0)
        + (localClock.pendingCommands.length - kept.length);
      localClock.pendingCommands = kept;
      if (kept.length > LOCAL_PENDING_COMMAND_LIMIT) {
        localClock.active = false;
        cancelLocalClockWake();
        releaseFlightControls('input-overflow');
        throw new RangeError('Flight command capacity exceeded while accepting ordered input');
      }
    }
  }
  const explicitSteps = Number.isSafeInteger(msg.steps) ? msg.steps : 0;
  // A command arriving while the autonomous clock is active can join the next
  // fixed-step tick. Calling runLocalClockTick(true) here made every rAF cursor
  // projection and input batch pay a second zero-step whole-host pack. Paused
  // or inactive clocks still flush immediately so menus, load/boot RPCs, and
  // lifecycle transitions cannot wait on a timer that is intentionally off.
  if (!localClock.active || localClock.scale <= 0 || continueAdmissionHeld() || explicitSteps > 0
      || msg.continueAdmissionReady != null) {
    await runLocalClockTick(true, explicitSteps, true, msg.continueAdmissionReady);
  }
  scheduleLocalClock();
}

function primeCombatPictureHandback(opening, state) {
  const { handback, admissionGeneration, lifecycleGeneration } = opening;
  if (!localClock.enabled || localClock.stopped || localClock.active !== false || continueAdmissionHeld()
      || state?.mode !== 'flight' || !state.render) {
    return finishCombatPictureOpening(opening, null, 'handback-not-held');
  }
  const { sectorId, enterSerial, minimumTick, playerId, playerGeneration, epoch } = handback;
  const committed = lastFlightPictureCommit;
  const player = state.entities.get(playerId);
  if (!combatDrawWriter || committed.writer !== combatDrawWriter || epoch !== combatDrawEpoch || committed.epoch !== epoch
      || admissionGeneration !== requestedDrawAdmission || admissionGeneration !== combatDrawAdmission
      || lifecycleGeneration !== localClock.lifecycleGeneration || lifecycleGeneration !== combatDrawLifecycle
      || committed.admission !== admissionGeneration || committed.lifecycle !== lifecycleGeneration
      || committed.state !== state || committed.world !== state.world || committed.entities !== state.entities
      || committed.tick !== state.tick || state.tick < minimumTick || combatPoseState !== state || combatPoseTick !== state.tick
      || state.playerId !== playerId || !player || player.alive === false || player.occupantGeneration !== playerGeneration
      || player !== committed.player || player !== combatDrawPlayer || state.entities !== combatDrawEntities
      || state.world?.currentSectorId !== sectorId || state.world?.enterSerial !== enterSerial
      || committed.sectorId !== sectorId || committed.enterSerial !== enterSerial
      || combatDrawSector !== sectorId || combatDrawEnterSerial !== enterSerial) {
    return finishCombatPictureOpening(opening, null, 'handback-commit-unavailable');
  }
  if (handback.kind === 'foundry') {
    const plan = foundryWaveFor(state, state.tick);
    if (!plan || plan !== committed.wavePlan || plan.arenaId !== handback.arenaId
        || plan.runToken !== handback.runToken || plan.wave !== handback.wave) {
      return finishCombatPictureOpening(opening, null, 'handback-foundry-plan-unavailable');
    }
  } else if (state.run?.kind !== 'adventure' || !state.world.activeSector
      || state.world.activeSector !== committed.activeSector || state.world.frameOriginSeq !== committed.frameOriginSeq) {
    return finishCombatPictureOpening(opening, null, 'handback-adventure-scene-unavailable');
  }
  opening.priming = true;
  try {
    // The sole existing writer encodes the held commit once. Its opening path
    // copies that frame to the staged source before the ordinary send takes it.
    publishCombatDraw(state, committed.commits);
  } catch (_) { /* The ordinary clock remains held while the caller chooses its recovery route. */ }
  finishCombatPictureOpening(opening, null, 'handback-sample-unavailable');
}

async function primeCombatPictureOpening(token) {
  const opening = pendingCombatPictureOpening;
  if (!opening || opening.token !== token || opening.priming) return;
  const state = host.state;
  if (opening.handback) return primeCombatPictureHandback(opening, state);
  if (opening.restore) {
    const saved = heldContinueSource;
    const { restore, admissionGeneration, lifecycleGeneration, port } = opening;
    const disposition = inspectContinueAdmission(restore, admissionGeneration);
    if (!localClock.enabled || localClock.stopped || !continueAdmissionHeld()
      || admissionGeneration !== requestedDrawAdmission || lifecycleGeneration !== localClock.lifecycleGeneration
      || combatDrawAdmission !== admissionGeneration || combatDrawLifecycle !== lifecycleGeneration
      || saved?.admission !== admissionGeneration || saved.epoch !== combatDrawEpoch
      || saved.sequence !== restore.packetSequence || state?.run?.kind !== 'adventure'
      || disposition !== 'accepted') {
      finishCombatPictureOpening(opening, null, disposition === 'accepted'
        ? 'restore-sample-unavailable' : `restore-${disposition}`);
      return;
    }
    if (saved.failure) {
      finishCombatPictureOpening(opening, null, saved.failure);
      return;
    }
    opening.priming = true;
    const identity = { token, admissionGeneration, lifecycleGeneration, opening: true,
      epoch: saved.epoch, transport: saved.descriptor ? 'shared' : 'transfer' };
    const candidate = stageCombatPictureSource(port, identity, saved.descriptor, localWallNowMs, null, saved.scene);
    if (candidate.active && (saved.descriptor || candidate.publish({ copyPendingTransfer: () => saved.transfer }))) {
      stagedCombatPicture = candidate;
      const { tick, playerId, playerGeneration, sectorId, enterSerial } = restore;
      finishCombatPictureOpening(opening, { epoch: saved.epoch, sequence: saved.sequence,
        coverageTick: tick, gameplayCommit: 0, physicsCommit: 0, playerId, playerGeneration, sectorId, enterSerial }, null);
    } else {
      finishCombatPictureOpening(opening, null, 'sample-post-failed');
    }
    return;
  }
  const foundry = state?.run?.ruleset === SWARM_RULESET && typeof state.run.arenaId === 'string' && state.run.arenaId.length > 0;
  if (!localClock.enabled || localClock.stopped || localClock.scale !== 0 || continueAdmissionHeld()
    || opening.admissionGeneration !== requestedDrawAdmission || opening.lifecycleGeneration !== localClock.lifecycleGeneration
    || state?.mode !== 'flight' || (!foundry && state.run?.kind !== 'adventure')
    || !state.render) {
    finishCombatPictureOpening(opening, null, 'opening-not-held');
    return;
  }
  if (opening.arrival) {
    const { sectorId, enterSerial, minimumTick } = opening.arrival;
    const committed = lastFlightPictureCommit;
    if (state.run?.kind !== 'adventure' || state.world?.currentSectorId !== sectorId
      || state.world?.enterSerial !== enterSerial || state.tick < minimumTick
      || effectiveTimeScale() !== 0 || committed.state !== state || committed.tick !== state.tick
      || committed.world !== state.world || committed.entities !== state.entities
      || committed.sectorId !== sectorId || committed.enterSerial !== enterSerial
      || committed.player !== state.entities.get(state.playerId)
      || committed.admission !== opening.admissionGeneration || committed.lifecycle !== opening.lifecycleGeneration) {
      finishCombatPictureOpening(opening, null, 'arrival-commit-unavailable');
      return;
    }
    opening.priming = true;
    try {
      // Re-publish the held destination from its completed gameplay and physics
      // commit. Arrival already ran its gameplay step and must not run another.
      publishCombatDraw(state, committed.commits);
    } finally {
      finishCombatPictureOpening(opening, null, 'arrival-sample-unavailable');
    }
    return;
  }
  opening.priming = true;
  const render = state.render;
  const wasRecovering = render.workerPictureRecovering;
  render.workerPictureRecovering = true;
  releaseFlightControls('opening-picture-prime');
  try {
    // Run only the normal fixed-step authority, without starting its wall clock.
    // An armed Foundry room plans its opening on the next gameplay step.
    for (let step = 0; step < LOCAL_MAX_STEPS && pendingCombatPictureOpening === opening; step++) {
      await runLocalClockTick(true, 1);
    }
  } finally {
    render.workerPictureRecovering = wasRecovering;
    finishCombatPictureOpening(opening, null, 'opening-sample-unavailable');
  }
}

// One directive, one dispatch — shared by the pre-arm message path and the
// post-arm ring park loop. Returns true only for 'shutdown'.
async function dispatchDirective(msg) {
  if (directiveDecodeFailed) return true;
  try {
    if (msg.kind === 'init') {
      // Simulation publishes authored source strings; locale selection belongs to the main
      // presentation owner. Optional keyed catalogs must not delay this realm's init.
      // The bytes ride the init zero-copy when the main thread already downloaded them —
      // the network fetch is only the fallback (a restart, a node fixture, a hiccup-free path).
      if (msg.modelTruthCensusBytes) installModelTruthCensusBytes(msg.modelTruthCensusBytes);
      else await loadModelTruthCensus(msg.modelTruthCensusUrl);
      // Boot rehearsal: before the real game exists, a throwaway Swarm fight runs a few seconds in
      // its own host so the combat paths are compiled and optimised before the player's first
      // fight instead of inside it. Once per worker.
      let bootRehearsal = null;
      if (!rehearsed && msg.profile === 'production' && msg.bootRehearsal === true
        // A real browser worker only (node fixtures drive this module through a stub self).
        && typeof WorkerGlobalScope !== 'undefined') {
        rehearsed = true;
        bootRehearsal = await rehearseSimWorkload(createSimHost, { scenarioContract: msg.scenarioContract || null });
        // The rehearsal ran in this realm: give storage and the Crucible record runtime back clean.
        reclaimLaneStorage();
        try { resetCrucibleRuntime(); } catch (_) { /* nothing to reset */ }
      }
      combatDrawTransport = msg.profile === 'production' && msg.clockMode === 'worker-local'
        && ['shared', 'transfer'].includes(msg.combatDrawTransport)
        ? msg.combatDrawTransport : null;
      acceptDrawAdmission(msg);
      appendCombatActorRows = combatDrawTransport ? createRepresentativeCombatActorWriter() : null;
      const result = await init({ ...msg, combatDrawTransport });
      if (combatDrawTransport) result.combatDrawPackets = COMBAT_DRAW_PACKET_SCHEMA;
      if (bootRehearsal) result.bootRehearsal = bootRehearsal;
      localClock.enabled = msg.clockMode === 'worker-local';
      localClock.extendedFlightTiming = msg.extendedFlightTiming === true;
      localClock.directiveMarks = msg.directiveMarks === true;
      poseWriter = localClock.enabled
        ? createPoseTableWriter(msg.poseTable || null) : null;
      poseTransferInFlight = 0;
      if (msg.posePort && (combatDrawTransport || (poseWriter && !poseWriter.shared))) {
        posePort = msg.posePort;
        posePort.onmessage = (event) => {
          if (event?.data?.kind === 'combatDrawCredit') {
            releaseCombatDrawTransfer(event.data);
          }
          else if (event?.data?.kind === 'requiredOutcomeAck') releaseRequiredCombatOutcomes(event.data);
          else if (event?.data) releasePoseTableTransfer(event.data);
        };
      }
      gameplayFactWriter = createGameplayFactWriter(msg.gameplayFactChannel);
      localClock.stopped = false;
      // E1 stall harness (?simStall=): the main lane ships the requested cycle on init.
      localClock.stallCycle = Array.isArray(msg.simStall) && msg.simStall.length
        ? msg.simStall : null;
      localClock.stallIndex = 0;
      localClock.stallApplications = 0;
      localClock.stallTotalMs = 0;
      localClock.scale = Number.isFinite(msg.timeScale) ? Math.max(0, msg.timeScale) : 0;
      refreshLocalClockScale(msg.timeScale);
      localClock.lifecycleGeneration = Number.isSafeInteger(msg.generation) ? msg.generation : 0;
      localClock.anchorMs = localNowMs();
      localClock.deadlineMs = 0;
      const leanTransport = configureLeanTransport(msg, result);
      // Legacy ready stays byte for byte unless the init asked for the table or the ring.
      if (msg.renderTable || msg.eventRing) result.leanTransport = leanTransport;
      self.postMessage({ kind: 'ready', seq: msg.seq, ...result });
      // Arm the envelope rings only after 'ready' posts — the channel contract
      // flips post-arm and stray pre-arm messages must drain first.
      const arena = bindSabJournalArena(msg.sabArena);
      localClock.sabArena = arena;
      if (arena) {
        sabEnv = bindSabEnvelopeChannel(arena, SAB_STRUCTURED_CODEC);
        if (sabEnv) {
          offerCombatDrawSpare();
          sabParkLoop().catch((error) => {
            // The post-arm pump owns every queued command; a silent rejection would leave
            // the lane waiting on a dead reader with only the stall watchdog to notice.
            try {
              postErrorToMain({ kind: 'error', message: `sabParkLoop failed: ${error?.message || String(error)}`, stack: error?.stack || null });
            } catch (_) { /* the channel itself may be down */ }
          });
        }
      }
    } else if (msg.kind === 'clockControl') {
      await handleLocalClockControl(msg);
    } else if (msg.kind === 'clockCommand') {
      await handleLocalClockCommand(msg);
    } else if (msg.kind === 'primeCombatPictureOpening') {
      await primeCombatPictureOpening(msg.token);
    } else if (msg.kind === 'clockAck') {
      await handleLocalClockAck(msg);
    } else if (msg.kind === 'tick') {
      const reply = await tick(msg);
      reply.kind = 'tickDone';
      reply.seq = msg.seq;
      postTickLikeReply(reply);
    } else if (msg.kind === 'finalize') {
      const result = await finalize();
      self.postMessage({ kind: 'done', seq: msg.seq, ...result });
    } else if (msg.kind === 'shutdown') {
      if (pendingCombatPictureOpening) finishCombatPictureOpening(pendingCombatPictureOpening, null, 'shutdown');
      retireStagedCombatPicture('shutdown');
      localClock.stopped = true;
      localClock.active = false;
      if (wireRetry != null) clearTimeout(wireRetry);
      wireRetry = null;
      if (outcomeCreditRetry !== null) clearTimeout(outcomeCreditRetry);
      outcomeCreditRetry = null;
      poseTransferRetry = null;
      if (posePort) {
        posePort.close();
        posePort = null;
      }
      localDisarmStaleAckWatchdog();
      cancelLocalClockWake();
      closeLocalClockWakeChannel();
      localClock.deadlineMs = 0;
      shutdown();
      // storageOps rides every reply kind — writes must not wait for a
      // tickDone that may never come (shutdown races a queued autosave).
      let retainedStorage = localClock.latestReply?.storageOps;
      // Lean: durable messages the shared reply ring has not taken yet still owe their writes.
      const queued = takeQueuedLeanStorageOps();
      if (queued.length) retainedStorage = queued.concat(retainedStorage || []);
      const pendingStorage = drainStorageOps();
      const storageOps = retainedStorage?.length ? retainedStorage.concat(pendingStorage || []) : pendingStorage;
      self.postMessage({ kind: 'bye', seq: msg.seq, storageOps });
      localClock.latestReply = null;
      return true;
    }
  } catch (error) {
    postErrorToMain({
      kind: 'error',
      seq: msg && msg.seq,
      message: error && error.message ? error.message : String(error),
      stack: error && error.stack ? String(error.stack) : null,
    });
  }
  return false;
}

async function waitForSabCommand(seen) {
  // Atomics.wait blocks the worker event loop, which would also block the
  // worker-local fixed clock. Use waitAsync when available and a small timer
  // yield as the compatibility path for browsers that expose SAB without the
  // async primitive.
  if (!localClock.enabled) {
    sabEnvelopeWaitCommand(sabEnv, seen);
    return;
  }
  if (typeof Atomics.waitAsync === 'function') {
    const result = Atomics.waitAsync(sabEnv.header, SAB_CMD_SEQ_INDEX, seen);
    if (result && result.async && result.value && typeof result.value.then === 'function') {
      await result.value;
      return;
    }
    // A non-async result means the sequence already changed. Returning from
    // sabParkLoop immediately would spin in promise microtasks and starve the
    // worker's timer and message tasks. Yield one timer turn before the next
    // drain; the command is still observed on that next pass.
    await new Promise((resolve) => setTimeout(resolve, 0));
    return;
  }
  await new Promise((resolve) => setTimeout(resolve, 4));
}

// Post-arm pump: drain ready command cells, dispatch each in FIFO, then park
// until the next writer store. The local-clock path yields while parked so
// its timer can continue to advance the authoritative worker.
async function sabParkLoop() {
  for (;;) {
    // `seen` is read BEFORE the drain — a post landing mid-dispatch is already
    // counted and must make the next wait fall through to another drain pass.
    const seen = Atomics.load(sabEnv.header, SAB_CMD_SEQ_INDEX);
    const batch = [];
    sabEnvelopeDrain(sabEnv, 'cmd', (msg) => batch.push(msg));
    // Release ACKs before commands wait on authoritative work. Let the FIFO
    // path handle ACKs after a queued lifecycle advance or shutdown.
    for (const msg of batch) {
      if (msg.kind === 'shutdown' || ((msg.kind === 'clockControl' || msg.kind === 'clockCommand')
        && Number.isSafeInteger(msg.lifecycleGeneration)
        && msg.lifecycleGeneration > localClock.lifecycleGeneration)) break;
      releaseLocalClockAckOnReceipt(msg);
    }
    for (const msg of batch) {
      if (localClock.enabled) {
        // Timer-driven ticks and SAB commands share this chain. Without this
        // handoff, a command can mutate the host while a timer tick is in
        // progress, violating the fixed FIFO ordering of the transport.
        let shouldStop = false;
        chain = chain.then(async () => {
          shouldStop = await dispatchDirective(msg);
          return shouldStop;
        });
        await chain;
        if (shouldStop) return;
      } else if (await dispatchDirective(msg)) return;
    }
    await waitForSabCommand(seen);
  }
}

// The deterministic transport fixture uses the same merge and send seams as the worker.
export { localMergeReply, localMaterializePack, localAckReplyAction, localDurableCount, postTickLikeReply, publishLocalReply };

self.onmessage = (event) => {
  if (directiveDecodeFailed) return;
  const msg = event && event.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.kind === 'attachCombatPicture') {
    attachCombatPictureSource(msg);
    return;
  }
  if (msg.kind === 'detachCombatPicture') {
    if (stagedCombatPicture?.active && msg.token === stagedCombatPicture.token) retireStagedCombatPicture('detached');
    if (pendingCombatPictureOpening?.token === msg.token) {
      finishCombatPictureOpening(pendingCombatPictureOpening, null, 'detached');
    }
    return;
  }
  if (msg.kind === 'poseTableAck') {
    releasePoseTableTransfer(msg);
    return;
  }
  if (msg.kind === 'combatDrawCredit') {
    releaseCombatDrawTransfer(msg);
    return;
  }
  if (msg.kind === 'requiredOutcomeAck') {
    releaseRequiredCombatOutcomes(msg);
    return;
  }
  if (msg.kind === 'combatDrawSpareAck') {
    acknowledgeCombatDrawSpare(msg);
    return;
  }
  if (msg.kind === 'laneFlightTiming') {
    const fromMs = msg.fromEpochMs - performance.timeOrigin;
    const toMs = msg.toEpochMs - performance.timeOrigin;
    const budgetMs = localClock.extendedFlightTiming ? 120_000 : 60_000;
    const valid = Number.isFinite(fromMs) && Number.isFinite(toMs) && fromMs >= 0
      && fromMs < toMs && toMs - fromMs <= budgetMs && toMs <= localNowMs() + 1_000;
    self.postMessage({ kind: 'laneFlightTiming', seq: msg.seq, timing: valid ? flightStepDiagnostics({ fromMs, toMs }) : null });
    return;
  }
  // Probe harness: one blocked worker turn of `ms` (a heavy authoritative step), on demand.
  if (msg.kind === 'laneInjectStall') {
    const ms = Number(msg.ms);
    if (Number.isFinite(ms) && ms > 0 && ms <= 5000) localClock.oneShotStallMs = ms;
    return;
  }
  // Dev forced-stall harness: make every reply carry N inert durable rows (a dense retained reply).
  if (msg.kind === 'laneForce') {
    if (typeof msg.detailEveryCommand === 'boolean') localClock.detailEveryCommand = msg.detailEveryCommand;
    if (!('padRows' in msg)) return;
    const rows = Number(msg.padRows);
    localClock.forcePadRows = Number.isFinite(rows) && rows > 0 ? Math.min(20000, Math.floor(rows)) : 0;
    return;
  }
  if (msg.kind === 'laneHeartbeat') {
    const now = localNowMs();
    const sentAtMs = Number(msg.sentAtMs);
    const stamped = Number.isFinite(sentAtMs) && sentAtMs > 0
      && msg.clockKind === localHeartbeatClockKind();
    localClock.lastHeartbeatAtMs = now;
    if (stamped && sentAtMs > localClock.lastHeartbeatSentAtMs) {
      const lastSentAt = localClock.lastHeartbeatSentAtMs;
      const gap = lastSentAt > 0 ? sentAtMs - lastSentAt : 0;
      localClock.lastHeartbeatSentAtMs = sentAtMs;
      localClock.lastHeartbeatProductionGapMs = gap;
      localClock.lastHeartbeatProcessingLagMs = Math.max(0, localWallNowMs() - sentAtMs);
      if (localClock.active && localClock.scale > 0 && gap > LOCAL_PRESENTATION_GAP_MS) {
        localClock.heartbeatSilences++;
        localClock.heartbeatSilenceMs += gap - LOCAL_PRESENTATION_GAP_MS;
      }
    } else if (!stamped) {
      localClock.lastHeartbeatSentAtMs = 0;
      localClock.lastHeartbeatProductionGapMs = 0;
      localClock.lastHeartbeatProcessingLagMs = 0;
    }
    // A heartbeat can prompt an overdue wake, but its absence never gates the
    // worker's own task/timer path or changes its anchor and accumulated time.
    if (localClock.wake && now - localClock.wake.dueAtMs >= LOCAL_TIMER_MS) {
      localClock.wake.fire();
    }
    // Apply a valid ACK before checking the deadline. A foreground message can
    // recover an expired credit even when the worker timer queue is delayed.
    recoverClockCreditFromHeartbeat(msg);
    const watchdog = localClock.ackWatchdog;
    if (watchdog !== null && now >= watchdog.deadlineMs) localRecoverStaleAck(watchdog);
    if (Number.isSafeInteger(msg.motionSampleId)) {
      // This path stays out of the directive chain and the SAB reply ring, so
      // a stalled pose reply cannot also hide the current worker watermarks.
      const header = sabEnv?.header;
      self.postMessage({
        kind: 'laneHeartbeatSample',
        motionSampleId: msg.motionSampleId,
        sampledAtMs: now,
        active: localClock.active,
        scale: localClock.scale,
        lifecycleGeneration: localClock.lifecycleGeneration,
        steps: localClock.stepCount,
        directiveTicks: localClock.directiveTick,
        appliedCommandSequence: localClock.appliedCommandSequence,
        wakePending: localClock.wake !== null,
        tickQueued: localClock.tickQueued,
        backpressured: localClock.backpressured,
        retainedRows: localClock.durableCount,
        unacked: localClock.unackedSequences.length,
        oldestUnackedSequence: localClock.unackedSequences[0] ?? null,
        replySequence: localClock.replySequence,
        staleAckRecoveries: localClock.staleAckRecoveries,
        shedInputPublishes: localClock.shedInputPublishCount || 0,
        sabCommandSequence: header ? Atomics.load(header, SAB_CMD_SEQ_INDEX) : null,
        sabReplySequence: header ? Atomics.load(header, SAB_REPLY_SEQ_INDEX) : null,
        sabReplyFreeCount: header ? Atomics.load(header, SAB_REPLY_FREE_INDEX) : null,
      });
    }
    return;
  }
  releaseLocalClockAckOnReceipt(msg);
  chain = chain.then(() => dispatchDirective(msg));
};

self.onmessageerror = () => {
  if (directiveDecodeFailed) return;
  directiveDecodeFailed = true;
  localClock.active = false;
  localClock.stopped = true;
  cancelLocalClockWake();
  localDisarmStaleAckWatchdog();
  // A lost directive has no sequence to acknowledge. Tell main on the same channel
  // that carries boot and ready, even if the reply ring has not been armed.
  try {
    self.postMessage({ kind: 'error', message: 'sim worker directive deserialization failed' });
  } finally {
    self.close();
  }
};

self.postMessage({ kind: 'boot', workerDataPresent: false });
