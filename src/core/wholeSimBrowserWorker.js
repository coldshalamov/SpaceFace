// Dedicated worker for the authoritative simulation. Directives share a
// promise chain so a pending reload finishes before the next input applies.
//
// Live flight publishes latest-wins poses and ordered event records. The
// message port carries controls, durable state and any event ring spill.

import { prepareWorkerModules } from '../runtime/workerSystemFactoryTable.js';
import { epochNowMs as localWallNowMs, heartbeatClockKind as localHeartbeatClockKind } from './wallNow.js';
import {
  createSimHost,
  createLaneProgressPublisher,
} from '../runtime/laneSimulationService.js';
import { nowNs } from '../sim/runtime/simRealm.js';
import { PHYSICS_BUILD } from './physicsModules.js';
import { initializePhysicsModules } from './initializePhysicsModules.js';
import {
  PacingRamp, INSTANT_EDGE_PACING_BELOW, isInstantTelekinesisEdge, nextFixedStepDeadline, nowMs as clockNowMs,
  SIM_DT, CLOCK_WORK_BUDGET_MS, MAX_CLOCK_STEPS,
} from './clock.js';
import { FlightStepClock } from './flightPacing.js';
import { expireTimeEffectHolds, nextTimeEffectDeadline, readTimeEaseMs } from './timeEffects.js';
import { createTimingHistogram, observeTiming, timingPercentile } from './timingHistogram.js';
import { installModelTruthCensusBytes } from '../data/modelTruth.js';
import { createPoseTableWriter } from './simPoseTable.js';
import { createRenderTable, createRenderTableWriter } from './renderTable.js';
import { needsRoomPose } from './entityQuery.js';
import { archetypeIndexOf } from '../data/archetypeKeys.js';
import { SimEventRingProducer, MAX_UNREAD_EVENT_RECORDS } from './simEventRing.js';
import { createInputRing } from './inputRing.js';
import { createLeanTurnPublisher } from './leanTurnPublish.js';
import { COMBAT_DRAW_PACKET_SCHEMA } from '../runtime/combatDrawPacket.js';
import { createProjectileDrawWriter } from '../runtime/projectileDrawFrames.js';
import { createRepresentativeCombatActorWriter } from '../runtime/representativeCombatActors.js';
import { createCombatLineAcquisitionWriter, fillCommittedLine } from '../runtime/combatLineFrames.js';
import {
  stampCapturedImpactCue,
  createRequiredCombatOutcomeProducer,
  isRequiredCombatOutcome,
} from '../runtime/requiredCombatOutcomes.js';
import { fillCombatBeamRows } from '../runtime/combatBeamFrames.js';
// Transfer fallback only. Shared workers publish the roster in the render table.
let poseWriter = null;
let posePort = null;

function closePosePort(port) {
  if (!port) return;
  try { port.onmessage = null; } catch { /* the close below still runs */ }
  try { port.close(); } catch { /* a dead port must not abort the retire */ }
  if (port === posePort) posePort = null;
}

const laneProgress = createLaneProgressPublisher(localNowMs, msg => (posePort || self).postMessage(msg));

function answerLanePing(msg, port) {
  if (localClock.stopped) return;
  try { port.postMessage(laneProgress.pong(msg.id)); }
  catch { /* a dead port answers nothing; the supervisor owns the stall */ }
}

let poseTransferSequence = 0;
let poseTransferInFlight = 0;
let poseTransferInFlightStep = 0;
let poseTransferRetry = null;
let poseTransferPostFailures = 0;
let poseTransferAckTimeouts = 0;
let recycledRoster = null;
let transferRoster = false;
// Bounded ack budget (~0.5 s at 60 Hz), mirroring the outcome-credit retry
// precedent below: a successfully posted transfer whose ack never returns
// must not freeze poses for the worker's life.
const POSE_TRANSFER_ACK_STEP_BUDGET = 30;
function postPoseTableTransfer() {
  if (!poseWriter || poseWriter.shared || localClock.stopped) return;
  if (poseTransferInFlight) {
    if (localClock.stepCount - poseTransferInFlightStep < POSE_TRANSFER_ACK_STEP_BUDGET) return;
    // The ack is lost: abandon the transferred buffer and fall through to
    // repost the newest pending suffix under a fresh sequence. The stale
    // ack, if it ever arrives, no longer matches the new flight.
    poseTransferInFlight = 0;
    poseTransferInFlightStep = 0;
    poseTransferAckTimeouts++;
  }
  const buffer = poseWriter.takeTransfer(recycledRoster) ?? poseTransferRetry;
  if (!buffer) return;
  recycledRoster = null;
  const sequence = ++poseTransferSequence;
  try {
    (posePort || self).postMessage({ kind: 'poseTable', sequence, buffer }, [buffer]);
    poseTransferInFlight = sequence;
    poseTransferInFlightStep = localClock.stepCount;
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
  poseTransferInFlightStep = 0;
  if (transferRoster && msg.buffer instanceof ArrayBuffer) recycledRoster = msg.buffer;
  postPoseTableTransfer();
}

// Clocked flight always publishes ordered records. Shared memory and a
// transferable spill carry the same sequence. Durable
// effects travel beside it. Pose publication never waits for a reply.
let renderTableWriter = null;
let renderTableLifecycle = -1;
// Expansion handshake: on essential overflow the active writer holds the last
// good frame and this realm asks (single-flight, tagged) for a larger PRIVATE
// candidate descriptor. Writes route to the candidate until the lane proves a
// complete adjacent pair and posts the tagged activation; a failed or stale
// receipt leaves the active writer (and its frame) untouched.
let renderTableWriterOptions = null;
let renderTableCandidate = null; // { generation, writer, need, acked }
let expansionPending = null; // { generation, need }
let expansionGeneration = 0;
let expansionFailedNeed = null;
let expansionLastHeldSeen = 0;
let workerIncarnation = null;
let workerAttemptId = null;
let expansionLastAbandonedGeneration = -1;
const expansionStats = {
  requests: 0, staleReceipts: 0, failures: 0, activations: 0, candidateAcks: 0,
  postFailures: 0, postDrops: 0,
};

// Expansion posts retry boundedly like every other worker message class: a throw
// queues the message for the wire-retry timer (FIFO, capped attempts). A dropped
// request frees its pending generation so the next held tick can re-ask; a dropped
// candidate ack is re-posted by the next candidate publish (acked stays false).
const EXPANSION_POST_MAX_ATTEMPTS = 8;
const EXPANSION_POST_QUEUE_MAX = 16;
const pendingExpansionPosts = [];

function dropExpansionPost(msg) {
  if (msg.kind === 'renderTableExpansionRequest' && expansionPending?.generation === msg.generation) {
    expansionPending = null;
  }
  if (msg.kind === 'renderTableExpansionCandidate'
    && renderTableCandidate?.generation === msg.generation) {
    // The ack exhausted its bounded retries: clear the flag so the next
    // candidate publish re-posts it. The lane gates activation and transfer
    // routing on that ack, so a stuck true orphans a healthy candidate.
    renderTableCandidate.acked = false;
  }
}

function flushExpansionPosts() {
  while (pendingExpansionPosts.length) {
    const item = pendingExpansionPosts[0];
    try {
      (posePort || self).postMessage(item.msg);
      pendingExpansionPosts.shift();
    } catch {
      expansionStats.postFailures++;
      item.attempts++;
      if (item.attempts > EXPANSION_POST_MAX_ATTEMPTS) {
        pendingExpansionPosts.shift();
        expansionStats.postDrops++;
        dropExpansionPost(item.msg);
      } else {
        scheduleWireRetry();
        break;
      }
    }
  }
}

function postExpansionMessage(msg) {
  try { (posePort || self).postMessage(msg); } catch {
    expansionStats.postFailures++;
    pendingExpansionPosts.push({
      msg: { ...msg, ...(msg.needed ? { needed: { ...msg.needed } } : {}) }, attempts: 1,
    });
    if (pendingExpansionPosts.length > EXPANSION_POST_QUEUE_MAX) {
      expansionStats.postDrops++;
      dropExpansionPost(pendingExpansionPosts.shift().msg);
    }
    scheduleWireRetry();
  }
}

function expansionTag() {
  return { incarnation: workerIncarnation, attemptId: workerAttemptId };
}

function expansionMatches(msg, generation) {
  return !!msg && msg.generation === generation
    && msg.incarnation === workerIncarnation && msg.attemptId === workerAttemptId;
}

function expansionNeedExceeds(need, floor) {
  return !floor || need.rows > floor.rows || need.beams > floor.beams
    || need.tether > floor.tether || need.projectiles > floor.projectiles;
}

function maybeRequestExpansion(writer) {
  const stats = writer.getStats();
  if (stats.overflowHeld <= expansionLastHeldSeen) return;
  expansionLastHeldSeen = stats.overflowHeld;
  if (expansionPending || renderTableCandidate) return;
  const need = writer.expansionNeed();
  if (!expansionNeedExceeds(need, expansionFailedNeed)) return;
  const generation = ++expansionGeneration;
  expansionPending = { generation, need };
  expansionStats.requests++;
  postExpansionMessage({
    kind: 'renderTableExpansionRequest', generation, ...expansionTag(),
    nativeReceipt: expansionTag(), needed: need,
  });
}

function acceptRenderTableExpansion(msg) {
  if (!expansionPending || !expansionMatches(msg, expansionPending.generation)) {
    expansionStats.staleReceipts++;
    return;
  }
  const generation = expansionPending.generation;
  try {
    const descriptor = msg.descriptor ?? createRenderTable({
      transfer: true, capacity: msg.needed.rows, beamCapacity: msg.needed.beams,
      tetherCapacity: msg.needed.tether, projectileCapacity: msg.needed.projectiles,
    });
    const writer = createRenderTableWriter(descriptor, renderTableWriterOptions);
    renderTableCandidate = { generation, writer, need: expansionPending.need, acked: false };
    if (transferRoster) poseWriter = writer;
  } catch (error) {
    expansionStats.failures++;
    expansionFailedNeed = expansionPending.need;
    expansionPending = null;
    postExpansionMessage({ kind: 'renderTableExpansionFailed', generation, ...expansionTag() });
  }
}

function failRenderTableExpansion(msg) {
  if (!expansionPending || !expansionMatches(msg, expansionPending.generation)) {
    expansionStats.staleReceipts++;
    return;
  }
  expansionStats.failures++;
  expansionFailedNeed = expansionPending.need;
  expansionPending = null;
}

function activateRenderTableExpansion(msg) {
  if (!renderTableCandidate || !expansionMatches(msg, renderTableCandidate.generation)) {
    expansionStats.staleReceipts++;
    // The lane activated a candidate this realm already abandoned (its pair landed
    // before the Failed task ran): re-post the failure so the lane reverts to the
    // active reader instead of diverging onto the dead candidate forever.
    if (expansionLastAbandonedGeneration >= 0
      && expansionMatches(msg, expansionLastAbandonedGeneration)) {
      expansionStats.failures++;
      postExpansionMessage({
        kind: 'renderTableExpansionFailed', generation: msg.generation, ...expansionTag(),
      });
    }
    return;
  }
  renderTableWriter = renderTableCandidate.writer;
  // overflowHeld is local to each writer. Carrying the previous counter
  // would ignore the new table's first overflows, freezing the last picture.
  expansionLastHeldSeen = 0;
  renderTableLifecycle = localClock.lifecycleGeneration;
  renderTableCandidate = null;
  expansionPending = null;
  expansionFailedNeed = null;
  expansionStats.activations++;
  if (transferRoster) poseWriter = renderTableWriter;
}

function abandonRenderTableCandidate() {
  const generation = renderTableCandidate.generation;
  // Bound the retry: the failed sizes become the floor, so re-asking happens only
  // when observed need grows past the candidate that just failed — never an
  // allocate/abandon loop at the same sizes (e.g. a throwing filler).
  expansionFailedNeed = renderTableCandidate.need;
  expansionLastAbandonedGeneration = generation;
  renderTableCandidate = null;
  expansionPending = null;
  if (transferRoster) poseWriter = renderTableWriter;
  postExpansionMessage({ kind: 'renderTableExpansionFailed', generation, ...expansionTag() });
}

const lean = {
  publisher: null,
  ringMode: null,
  initError: null,
  tableError: null,
  journalEnd: 0,
  ackedJournalEnd: 0,
  durablePosts: 0,
  tableWriteFailures: 0,
};

// The worker names each body's look in the table at publish: a pure read of the fields stamped
// at spawn (archetypeKeys.js), cached per entity there so an unchanged body rebuilds no key.
// A visual change (what ship:appearanceChanged announces) mutates those fields during the step,
// before this publish, so the next row already carries the new id and the writer bumps membership
// for it; no event subscription or journal record is needed for the feed to know what to draw.
function renderTableArchetypeOf(state, e) {
  return archetypeIndexOf(e);
}

function publishRenderRoster(state, journal, restore = null, combat = null) {
  if (localClock.stopped || !state || !journal || typeof journal.getActiveGeneration !== 'function') return;
  if (!renderTableWriter) {
    // An offline non-combat client can request the old pose-only port.
    poseWriter?.write(state, journal, {
      lifecycleGeneration: localClock.lifecycleGeneration,
      appliedCommandSequence: localClock.appliedCommandSequence,
      steps: localClock.stepCount, replySequence: localClock.replySequence,
      retained: 0,
    });
    return;
  }
  if (renderTableLifecycle !== localClock.lifecycleGeneration) {
    renderTableWriter.reset();
    renderTableLifecycle = localClock.lifecycleGeneration;
  }
  const stamp = !restore && localClock.scheduledSteps > 0 ? fixedClock.stampFor(localClock.scheduledSteps) : null;
  const origin = globalThis.performance?.timeOrigin ?? 0;
  const now = combat?.monotonicMs ?? localNowMs();
  localClock.rate = stamp?.rate ?? (localClock.active ? pacingRamp.value(now) : 0);
  const deadlineMs = origin + (stamp?.deadlineMs ?? now);
  // A restore published outside a turn inherits the last fully emitted prefix.
  // For in-turn poses sealTurn replaces these stamps before exposing any rows.
  if (lean.publisher) {
    localClock.requiredDurableSequence = lean.publisher.stats.durableSequence;
    localClock.ringSeq = lean.publisher.producer.seq;
  }
  // A sealed restore always publishes to the ACTIVE writer: its receipt names the
  // active descriptor's epoch/publish, which is the only snapshot the lane matches
  // admission against. Routing it to a private candidate would strand the picture
  // where no reader can see it while autonomous stepping is held.
  const targetWriter = restore ? renderTableWriter : (renderTableCandidate?.writer ?? renderTableWriter);
  targetWriter.writeTick(state, state.tick, state.simTime, deadlineMs, journal, localClock, restore, combat);
  if (!restore && renderTableCandidate) {
    const candidateStats = renderTableCandidate.writer.getStats();
    if (candidateStats.overflowHeld > 0) {
      // The candidate was sized from yesterday's maxima and still cannot hold
      // the roster: abandon it (the lane drops its reader) and re-ask larger.
      abandonRenderTableCandidate();
    } else if (!renderTableCandidate.acked && candidateStats.published > 0) {
      renderTableCandidate.acked = true;
      expansionStats.candidateAcks++;
      postExpansionMessage({
        kind: 'renderTableExpansionCandidate', generation: renderTableCandidate.generation,
        ...expansionTag(),
      });
    }
  } else if (!restore) {
    maybeRequestExpansion(targetWriter);
  }
}

function onSimStep(state, journal, stepPhase) {
  // A frozen keepalive step ran in this turn and owns a scheduled slot, but it
  // has no new tick picture to publish. Consume the slot only, so the next
  // gameplay step reads the stamp for its own step, not the frozen step's.
  if (stepPhase === 'keepalive') {
    if (localClock.scheduledSteps > 0) localClock.scheduledSteps--;
    return;
  }
  localClock.stepCount++;
  laneProgress.complete();
  // A flight commit has already sealed this exact step, including its reliable
  // outcome watermark. Non-flight steps still publish their own roster.
  if (lastFlightPublication !== localClock.stepCount) publishRenderRoster(state, journal);
  if (localClock.scheduledSteps > 0) localClock.scheduledSteps--;
  // The step boundary stamps events after projection finishes merging impacts.
  if (lean.publisher) lean.publisher.boundaries.push(simulation.host.pendingEvents.length, state.tick);
}

// Init binds the table writer and the event producer.
function configureLeanTransport(msg) {
  renderTableWriter = null;
  renderTableWriterOptions = null;
  renderTableCandidate = null;
  expansionPending = null;
  expansionFailedNeed = null;
  expansionLastAbandonedGeneration = -1;
  pendingExpansionPosts.length = 0;
  expansionLastHeldSeen = 0;
  renderTableLifecycle = localClock.lifecycleGeneration;
  lean.publisher = null;
  lean.ringMode = null;
  lean.initError = null;
  lean.tableError = null;
  lean.journalEnd = 0;
  lean.ackedJournalEnd = 0;
  lean.durablePosts = 0;
  localClock.requiredDurableSequence = 0;
  localClock.ringSeq = 0;
  lastFlightPublication = -1;
  transferRoster = localClock.enabled && !msg.renderTable && !!combatDrawTransport;
  if (localClock.enabled && (msg.renderTable || transferRoster)) {
    try {
      const table = msg.renderTable ?? createRenderTable({ transfer: true });
      renderTableWriterOptions = {
        actors: appendCombatActorRows, acquisition: fillCombatLineAcquisition, vitals: simulation.host.tableVitals,
        include: needsRoomPose, archetypeOf: renderTableArchetypeOf,
        // Beams, the tether line and projectiles are written from the same state, in the same
        // seqlock window, as the poses they connect (the committed frame's own fillers).
        groups: { beams: fillCombatBeamRows, tether: fillCommittedLine, projectiles: createProjectileDrawWriter() },
      };
      renderTableWriter = createRenderTableWriter(table, renderTableWriterOptions);
    } catch (error) {
      lean.tableError = error?.message || String(error);
      if (combatDrawTransport) throw error;
    }
  }
  if (localClock.enabled) {
    // A non-isolated browser needs no descriptor or special reply handler.
    const ring = msg.eventRing;
    const buffer = !ring || ring === true || ring.spillOnly === true ? null : (ring.buffer ?? ring);
    try {
      lean.publisher = createLeanTurnPublisher(new SimEventRingProducer(buffer));
      lean.ringMode = buffer ? 'ring' : 'spill';
    } catch (error) {
      localClock.enabled = false;
      lean.initError = error?.message || String(error);
      throw new Error(`lean transport init failed: ${lean.initError}`, { cause: error });
    }
  }
  return {
    enabled: !!lean.publisher, ringMode: lean.ringMode, renderTable: renderTableWriter !== null,
    renderRoster: renderTableWriter !== null, transferRoster,
    initError: lean.initError, tableError: lean.tableError,
  };
}

function leanDiagnostics() {
  return {
    enabled: !!lean.publisher,
    ringMode: lean.ringMode,
    ...lean.publisher?.stats,
    durablePosts: lean.durablePosts,
    journalEnd: lean.journalEnd,
    ring: lean.publisher?.producer.diagnostics() ?? null,
    table: renderTableWriter ? renderTableWriter.getStats() : null,
    tableWriteFailures: lean.tableWriteFailures,
    renderExpansion: {
      ...expansionStats, pendingGeneration: expansionPending?.generation ?? -1,
      candidateGeneration: renderTableCandidate?.generation ?? -1,
      failedNeed: expansionFailedNeed, incarnation: workerIncarnation, attemptId: workerAttemptId,
    },
  };
}

// The lean turn wire format (record order, durable fields) lives in leanTurnPublish.js so a node
// worker harness can drive the exact same format around an in-process host.
export { buildLeanDurable, LEAN_REPLY_CARRIERS, writeLeanTurnRecords } from './leanTurnPublish.js';

function publishLeanTurn(reply, detail) {
  const message = lean.publisher.publish(reply, detail);
  // A restore table can arrive on the pose port before its final event turn.
  // Seal admission against the end of that turn, not the previous table stamp.
  if (pendingContinuePicture && reply.events?.some(event => event.t === 'save:restoreCommitted'
      && event.p?.continueAdmission === pendingContinuePicture.admission)) {
    pendingContinuePicture.requiredDurableSequence = lean.publisher.stats.durableSequence;
    pendingContinuePicture.ringSeq = lean.publisher.producer.seq;
    postContinuePicture();
  }
  for (const ack of message?.rpcAcks ?? []) {
    const stamp = ack.result?.publication;
    if (stamp && ack.nativeReceipt) Object.assign(stamp, ack.nativeReceipt, {
      requiredDurableSequence: lean.publisher.stats.durableSequence, ringSeq: lean.publisher.producer.seq,
    });
  }
  renderTableWriter?.sealTurn(lean.publisher.stats.durableSequence, lean.publisher.producer.seq);
  postPoseTableTransfer();
  if (Number.isSafeInteger(reply.journalEnd) && reply.journalEnd > lean.journalEnd) lean.journalEnd = reply.journalEnd;
  // Ring and spill are a single sequence. Post the whole final turn
  // before the fatal error, so even exhaustion cannot split a kill claim.
  try {
    if (message) {
      Object.assign(message, expansionTag());
      if (message.spill) self.postMessage(message, [message.spill.bytes]);
      else self.postMessage(message);
      lean.durablePosts++;
    }
    const producer = lean.publisher.producer;
    const unread = producer.unreadRecords();
    if (unread >= MAX_UNREAD_EVENT_RECORDS) {
      localClock.active = false;
      localClock.stopped = true;
      cancelLocalClockWake();
      postErrorToMain({ kind: 'error', message: `sim event journal full (${unread} unread records)`,
        journalOverflows: ++producer.overflows });
    }
  } catch (error) {
    localClock.active = false;
    localClock.stopped = true;
    cancelLocalClockWake();
    throw error;
  }
}

let combatDrawTransport = null;
let lastFlightPublication = -1;
let combatSequence = 0;
let combatDrawLifecycle = -1;
let combatDrawEpoch = 0;
let combatDrawAdmission = 0;
let requestedDrawAdmission = 0;
let appendCombatActorRows = null;
let combatDrawPlayer = null;
let combatDrawSector = null;
let combatDrawEntities = null;
let combatDrawEnterSerial = null;
const requiredOutcomes = createRequiredCombatOutcomeProducer();
const fillCombatLineAcquisition = createCombatLineAcquisitionWriter();
let postedOutcomeSequence = 0;
let outcomePostFailures = 0;
let outcomeCreditRetry = null;
let retryOutcomePost = false;
let retryInputReceiptPost = false;
let pendingContinuePicture = null;
let continueAdmissionDisposition = null;
let wireRetry = null;
let wireRetryDelay = 25;

function scheduleWireRetry() {
  if (wireRetry != null || localClock.stopped) return;
  wireRetry = setTimeout(() => {
    wireRetry = null;
    if (localClock.stopped) return;
    wireRetryDelay = Math.min(wireRetryDelay * 2, 250);
    if (poseTransferRetry) postPoseTableTransfer();
    if (retryOutcomePost) postRequiredCombatOutcomes();
    if (retryInputReceiptPost) postFlightActionReceipts();
    if (pendingContinuePicture?.ringSeq != null) postContinuePicture();
    if (pendingExpansionPosts.length) flushExpansionPosts();
    if (wireRetry == null) wireRetryDelay = 25;
  }, wireRetryDelay);
}

function acceptDrawAdmission(message) {
  if (Number.isSafeInteger(message.admissionGeneration) && message.admissionGeneration > requestedDrawAdmission) {
    requestedDrawAdmission = message.admissionGeneration;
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
  // Clock control can announce Again while the last arena is still stepping. The
  // prepared world owns the stamp carried by the roster and outcomes. A sector
  // or pilot change within that world keeps its launch stamp.
  if (stagedAdmission !== null || !combatDrawEpoch || changedWorld) {
    combatDrawLifecycle = -1;
    combatSequence = 0;
    const epoch = combatDrawEpoch + 1;
    combatDrawEpoch = epoch;
    if (stagedAdmission !== null) combatDrawAdmission = stagedAdmission;
    combatDrawSector = sector;
    combatDrawPlayer = player;
    combatDrawEntities = state.entities;
    combatDrawEnterSerial = enterSerial;
    requiredOutcomes.reset(epoch);
    if (outcomeCreditRetry !== null) clearTimeout(outcomeCreditRetry);
    outcomeCreditRetry = null;
    postedOutcomeSequence = 0;
    retryOutcomePost = false;
  }
  if (player) combatDrawPlayer = player;
}


function captureRequiredCombatOutcome(state, event, receipt) {
  const p = event.p;
  if (!isRequiredCombatOutcome(event.t, p, state.playerId)) return false;
  ensureCombatDrawWorld(state);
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
  if (localClock.stopped) return;
  const { acknowledged } = requiredOutcomes.getStats();
  if (outcomeCreditRetry !== null && acknowledged >= postedOutcomeSequence) {
    clearTimeout(outcomeCreditRetry);
    outcomeCreditRetry = null;
  }
  // Presentation ACKs depend on seeing a picture. Once the table laps the
  // last posted batch, every picture can require newer records, so withholding
  // them until that ACK would stall the view until the credit retry timer.
  const batch = requiredOutcomes.pending(retryCredit ? acknowledged : postedOutcomeSequence);
  if (!batch) return;
  try {
    (posePort || self).postMessage({ kind: 'requiredCombatOutcomes', admissionGeneration: combatDrawAdmission, ...batch });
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
  if (localClock.stopped) return;
  const records = simulation.peekFlightActionReceipts();
  if (!records) { retryInputReceiptPost = false; return; }
  try {
    (posePort || self).postMessage({ kind: 'flightActionReceipts', records });
    simulation.acknowledgeFlightActions(records.at(-1).sequence);
    retryInputReceiptPost = false;
  } catch {
    retryInputReceiptPost = true;
    scheduleWireRetry();
  }
}

function publishCombatDraw(state, commits, stagedAdmission = null, journal = simulation.host.journal, restore = null) {
  ensureCombatDrawWorld(state, stagedAdmission);
  const coverage = { epoch: combatDrawEpoch, coverageTick: state.tick, gameplayCommit: commits.gameplay };
  const sequence = combatSequence + 1;
  const stepCount = localClock.stepCount + (restore ? 0 : 1);
  const combat = {
    epoch: combatDrawEpoch, sequence, admissionGeneration: combatDrawAdmission,
    gameplayCommit: commits.gameplay, physicsCommit: commits.physics,
    resolvedInputSequence: commits.resolvedInputSequence, stepCount,
    timeOrigin: globalThis.performance?.timeOrigin ?? 0, monotonicMs: localNowMs(),
    outcomeSequence: requiredOutcomes.sequenceForCoverage(coverage),
  };
  publishRenderRoster(state, journal, restore, combat);
  if (!combat.published) { lean.tableWriteFailures++; return 0; }
  combatSequence = sequence;
  lastFlightPublication = stepCount;
  combatDrawLifecycle = localClock.lifecycleGeneration;
  const sealed = requiredOutcomes.seal(coverage);
  if (sealed > 0 || retryOutcomePost) postRequiredCombatOutcomes();
  return sequence;
}

function postContinuePicture() {
  if (pendingContinuePicture.admission !== requestedDrawAdmission || !simulation.continueAdmissionHeld()) {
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

function publishRestorePicture(state, identity, journal) {
  if (identity.admission !== requestedDrawAdmission) return null;
  resetLocalClockTiming();
  const receipt = { kind: 'continuePictureStaged', ...expansionTag(), ...identity };
  const packetSequence = publishCombatDraw(state, {
    gameplay: 0, physics: 0, resolvedInputSequence: simulation.flightStepDiagnostics()?.resolvedInputSequence ?? 0,
  }, identity.admission, journal, receipt);
  if (!packetSequence) throw new Error('Continue picture publication rejected');
  continueAdmissionDisposition = null;
  receipt.epoch = combatDrawEpoch;
  receipt.packetSequence = packetSequence;
  if (renderTableWriter && !Number.isSafeInteger(receipt.tablePublish)) {
    throw new Error('Continue roster publication rejected');
  }
  postPoseTableTransfer();
  const ilexArkMotionFrame = simulation.host.registry.get('ilexArk')?.readRestoredCarrierVaultMotionFrame();
  // The held picture can reach the renderer before the compatibility vitals reply.
  if (ilexArkMotionFrame) receipt.ilexArkMotionFrame = ilexArkMotionFrame;
  pendingContinuePicture = receipt;
  return receipt;
}

function applyContinueAdmissionReady(receipt, source, allowOpen) {
  if (!receipt || receipt.attemptId !== workerAttemptId || receipt.incarnation !== workerIncarnation) return;
  // A repeated readiness token is harmless and must not replace the acceptance receipt.
  if (!simulation.continueAdmissionHeld() && continueAdmissionDisposition?.status === 'accepted'
      && continueAdmissionDisposition.admission === receipt.admission) return;
  const decision = simulation.resolveContinueAdmission(receipt, requestedDrawAdmission, allowOpen);
  if (decision.status === 'accepted') {
    localClock.active = true;
    fixedClock.accumulator = 0;
    resetLocalClockTiming();
  }
  continueAdmissionDisposition = {
    ...decision, source, admission: receipt.admission, requestedAdmission: requestedDrawAdmission,
    lifecycleGeneration: localClock.lifecycleGeneration, clockActive: localClock.active,
    clockScale: localClock.scale, effectiveScale: simulation.effectiveTimeScale(),
  };
}

// Module evaluation and prepare own no game state. Only init constructs the single simulation for this worker.
let simulation = null;
let initClaimed = false;
// Realm-local access for the Node worker adapter. No inspection commands
// or live objects cross the browser worker protocol.
export function currentWorkerHost() { return simulation?.host ?? null; }
let saveWriterFailed = false;
let pendingSavePort;
function createWorkerSimulation() {
  return createSimHost({
    onAsyncSaveReady: requestAsyncSaveReply,
    onStep: onSimStep,
    onOperationSlice: laneProgress.complete,
    onFlightCommit: (state, commits) => publishCombatDraw(state, commits),
    onWorldPrepared: ensureCombatDrawWorld,
    onRestorePicture: publishRestorePicture,
    onFlightSpawn: (state, entity) => appendCombatActorRows?.recordBirth(state, entity),
    onFlightOutcome: captureRequiredCombatOutcome,
    poseTableOwnsTransforms: () => (renderTableWriter !== null || poseWriter !== null) && !localClock.stopped,
  });
}

let chain = Promise.resolve();
let directiveDecodeFailed = false;

function postErrorToMain(msg) {
  // The main port may already be gone (retire, detached transfer). Reporting
  // must never throw back into a cleanup or dispatch path.
  try { self.postMessage(workerIncarnation == null ? msg : { ...msg, ...expansionTag() }); } catch { /* nothing left to report to */ }
}

// Authoritative time keeps moving through a slow presentation frame. The
// event ring owns ordered changes. The table owns current poses and gauges.
const LOCAL_FIXED_DT = SIM_DT;
const LOCAL_MAX_STEPS = MAX_CLOCK_STEPS;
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
const LOCAL_WORK_BUDGET_MS = CLOCK_WORK_BUDGET_MS;
const LOCAL_DETAIL_INTERVAL_MS = 100;
// A stalled display can still deliver discrete actions and RPCs. Drain
// unusually long bursts in place, without shedding a press or advancing time.
const LOCAL_PENDING_COMMAND_LIMIT = 1024;

function advanceInputContext(generation) {
  if (!Number.isSafeInteger(generation) || generation <= localClock.lifecycleGeneration) return;
  localClock.rejectedContextInputs = (localClock.rejectedContextInputs || 0)
    + localClock.pendingCommands.discardFlightInput();
  localClock.lifecycleGeneration = generation;
  simulation.releaseFlightControls('input-context-changed', generation);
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
const LOCAL_TIMER_MS = LOCAL_FIXED_DT * 1000;
const LOCAL_MAX_CONSECUTIVE_TASK_WAKES = 4;
// Presentation gaps are diagnostics. Clock control messages own deliberate pause and suspension.
const LOCAL_PRESENTATION_GAP_MS = 1000;
let lastHeapPoll = -Infinity;
let workerHeapMiB = null;
function sampleWorkerHeap(now) {
  if (now - lastHeapPoll >= 1000) {
    lastHeapPoll = now;
    const bytes = globalThis.performance?.memory?.usedJSHeapSize;
    workerHeapMiB = Number.isFinite(bytes) ? bytes / 1048576 : null;
  }
  return workerHeapMiB;
}
// PERF-02 lane accounting window. The clockDiagnostics scalars already diff
// across any two reads; a completed window adds the distribution facts (per-step
// worker cost, measured wake cadence) that bare counters cannot carry. Samples
// live only inside one 15 s window — the published shape stays scalar-only like
// the rest of clockDiagnostics.
const LOCAL_PERF_WINDOW_MS = 15000;
const LOCAL_PERF_SAMPLE_LIMIT = 8192;
const localClock = {
  enabled: false,
  extendedFlightTiming: false,
  active: false,
  generation: 0,
  lifecycleGeneration: 0,
  scale: 0,
  scheduledSteps: 0,
  rate: 0,
  anchorMs: 0,
  deadlineMs: 0,
  wake: null,
  consecutiveTaskWakes: 0,
  directiveTick: 0,
  replySequence: 0,
  pendingCommandSequence: 0,
  // Highest main-lane command batch that completed successfully.
  appliedCommandSequence: 0,
  // Exclusive event cursor and durable watermark of the last sealed turn.
  requiredDurableSequence: 0,
  ringSeq: 0,
  pendingCommands: createInputRing(() => localClock.lifecycleGeneration),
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
  shedEventCount: 0,
  shedInputPublishCount: 0,
  backpressured: false,
  backpressureEpisodes: 0,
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
  // A slow authoritative tick must not leave one promise per timer turn queued
  // behind the shared directive chain. The next tick samples the elapsed wall
  // interval and applies the normal catch-up/shedding policy instead.
  tickQueued: false,
  saveReplyQueued: false,
  stopped: false,
};

// The one fixed-step clock: accumulator and owed-tick arithmetic live here (I3).
const fixedClock = new FlightStepClock();
// Wall-time pacing shaped by the time-effects request's easeMs (telekinesis slow time eases in
// and out instead of snapping). localClock.scale is always the TARGET; the ramp is the live rate.
const pacingRamp = new PacingRamp(1);
const wakeLateTiming = createTimingHistogram();
const sessionStepTimingRequest = { sessionOnly: true };

function localNowMs() {
  return clockNowMs();
}

function noteFrameHeartbeat(now, sentAtMs, frameGapMs) {
  const stamped = sentAtMs > 0;
  localClock.lastHeartbeatAtMs = now;
  if (stamped && sentAtMs > localClock.lastHeartbeatSentAtMs) {
    const lastSentAt = localClock.lastHeartbeatSentAtMs;
    const gap = lastSentAt > 0 ? (frameGapMs ?? sentAtMs - lastSentAt) : 0;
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
}

function localHeartbeatAgeMs(nowMsValue, wallNowMsValue) {
  if (localClock.lastHeartbeatSentAtMs > 0) {
    return Math.max(0, wallNowMsValue - localClock.lastHeartbeatSentAtMs);
  }
  return localClock.lastHeartbeatAtMs > 0
    ? Math.max(0, nowMsValue - localClock.lastHeartbeatAtMs) : null;
}

// Keep timer wakeups on the fixed-step deadline rather than adding a full
// interval after every asynchronous authoritative tick. A late callback (or a
// long tick) skips missed deadlines in one bounded jump; it never spins a
// zero-delay catch-up loop after the existing step cap has shed the debt.
export function nextLocalClockDeadline(deadlineMs, nowMs, intervalMs = LOCAL_TIMER_MS) {
  return nextFixedStepDeadline(deadlineMs, nowMs, intervalMs);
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

// Close [endMs - elapsedMs, endMs] at the eased rate (exact mean over the ramp), so owed steps
// are the same however often the host wakes during an ease.
function accrueLocalClockElapsed(elapsedMs, endMs = localNowMs()) {
  fixedClock.accrueInterval(endMs - elapsedMs, endMs, pacingRamp);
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
  fixedClock.resetPhase();
}

// Ready rebuilds and explicit ticks own their compact columns. Live turns
// publish records synchronously and never send their scratch through here.
function postJournalReply(outgoing, pack) {
  if (pack?.count > 0) {
    self.postMessage(outgoing, [pack.scalars.buffer, pack.kinds.buffer, pack.typeIndex.buffer]);
  } else {
    self.postMessage(outgoing);
  }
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
    owedTicks: fixedClock.owedTicks,
    shed: localClock.shedStepCount,
    deferred: localClock.budgetDeferredStepCount,
    fires: localClock.timerFires,
    directives: localClock.directiveTick,
    backpressureMs: localClock.backpressureTotalMs,
  };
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
  const flight = simulation.flightStepDiagnostics({ fromMs: localPerf.windowStartMs, toMs: now });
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

async function runLocalClockTick(force = false, explicitSteps = 0, continueAdmissionReady = null) {
  if (!localClock.enabled || localClock.stopped) return;
  const now = localNowMs();
  expireWorkerTimeHolds(now);
  const elapsedMs = localClock.anchorMs > 0 ? Math.max(0, now - localClock.anchorMs) : 0;
  localClock.anchorMs = now;

  let steps = 0;
  let shedSteps = 0;
  const hasExplicitSteps = continueAdmissionReady == null && Number.isSafeInteger(explicitSteps) && explicitSteps > 0;
  if (hasExplicitSteps) {
    steps = Math.min(LOCAL_MAX_STEPS, explicitSteps);
  } else if (continueAdmissionReady == null && localClock.active && localClock.scale > 0 && !simulation.continueAdmissionHeld()) {
    accrueLocalClockElapsed(elapsedMs, now);
    // Both worker transports use the shared four-step, bounded-debt clock.
    const taken = fixedClock.takeSteps({ capTicks: LOCAL_MAX_STEPS });
    steps = taken.steps;
    shedSteps = taken.shedSteps;
  }

  const startCount = localClock.stepCount;
  localClock.shedStepCount += shedSteps;

  const commands = localClock.pendingCommands.drain();
  const commandSequence = localClock.pendingCommandSequence;
  localClock.pendingCommandSequence = 0;
  const needsReply = force || steps > 0 || commands.length > 0 || continueAdmissionReady != null;
  if (!needsReply) return;
  // Lean trims its own journal: everything up to the last turn's end already went out on the ring.
  const ackJournalEnd = lean.journalEnd > lean.ackedJournalEnd ? lean.journalEnd : 0;
  lean.publisher.boundaries.length = 0;

  // Numeric dials travel with every pose. Domain and aux mirrors are
  // independent of presentation and flush immediately on direct commands.
  const detailNow = localNowMs();
  const commandsNeedDetail = commands.length > 0
    && localCommandsNeedDetail(commands);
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
  // Opening drains commands, including Continue, which can publish a roster
  // before the first simulation step.
  renderTableWriter?.beginTurn();
  const turn = await simulation.openSimulationTurn(directive, true);
  if (ackJournalEnd > 0) lean.ackedJournalEnd = ackJournalEnd;
  localClock.scheduledSteps = hasExplicitSteps ? 0 : steps;
  await simulation.advanceSimulationTurn(turn);
  if (localClock.stopped) return;
  localClock.scheduledSteps = 0;
  // A dock repair or fitting can complete on a turn with no physics step.
  // Refresh the gauges once on that command. Never overwrite a sealed restore.
  if (simulation.host.tableVitals && commandsNeedDetail && startCount === localClock.stepCount
      && !simulation.continueAdmissionHeld() && !pendingContinuePicture) publishRenderRoster(simulation.host.state, simulation.host.journal);
  applyContinueAdmissionReady(continueAdmissionReady, 'clockCommand', true);
  postFlightActionReceipts();
  const reply = simulation.projectSimulationTurn(turn, lean.publisher.journalScratch);
  // Keep the input source generation with each domain update.
  for (const row of reply.domainUpdates || []) {
    const root = row.segs[0];
    if (root === 'input' || root.startsWith('input.')) {
      row.inputGeneration = reply.lifecycleGeneration;
    }
  }
  // A budget limit is a yield between steps. Restore the part of the reserved
  // debt that did not execute. The next turn still applies the normal debt cap.
  const executed = Number.isSafeInteger(reply.stepsExecuted) ? reply.stepsExecuted : steps;
  // onSimStep stamps each published slot with its actual step, even when a
  // multi-step budget yields early. Keepalive steps can lack a roster.
  localClock.stepCount = startCount + executed;
  renderTableWriter?.completeSteps(localClock.stepCount);
  if (executed < steps) {
    const deferred = steps - executed;
    if (!hasExplicitSteps && !simulation.continueAdmissionHeld()) {
      fixedClock.accumulator += deferred * LOCAL_FIXED_DT;
      localClock.budgetDeferredStepCount += deferred;
    }
  }
  if (simulation.continueAdmissionHeld()) resetLocalClockTiming();
  if (!hasExplicitSteps && !force && localClock.active && localClock.scale > 0 && !simulation.continueAdmissionHeld()) {
    noteLocalLongGap(elapsedMs, now);
  }
  localClock.lastWorkMs = Number.isFinite(reply.workMs) ? reply.workMs : 0;
  refreshLocalClockScale();
  localPerfSample(reply, elapsedMs, !force && !hasExplicitSteps);
  // Only advance the watermark after the turn completes. A thrown authoritative
  // batch must never look consumed to the main lane.
  if (commandSequence > localClock.appliedCommandSequence) {
    localClock.appliedCommandSequence = commandSequence;
  }
  reply.kind = 'clockTick';
  reply.clockAccumulator = fixedClock.accumulator;
  reply.commandSequence = localClock.appliedCommandSequence;
  reply.clockShedSteps = shedSteps;
  localPerfRotate(localNowMs());
  // Only detail turns transmit clock diagnostics. Do no copying or timing
  // reads for a hand-only turn.
  if (replyDetail) reply.clockDiagnostics = {
    workerHeapMiB: sampleWorkerHeap(now),
    active: localClock.active,
    scale: localClock.scale,
    accumulator: fixedClock.accumulator,
    timerPending: localClock.wake !== null,
    timerFires: localClock.timerFires,
    directiveTicks: localClock.directiveTick,
    steps: localClock.stepCount,
    shedSteps: localClock.shedStepCount,
    shedEpisodes: fixedClock.shedEpisodes,
    longGaps: localClock.longGaps.slice(),
    budgetDeferredSteps: localClock.budgetDeferredStepCount,
    detailDirectives: localClock.detailDirectives,
    detailForcedByCommands: localClock.detailForcedByCommands,
    detailSkippedHandOnly: localClock.detailSkippedHandOnly,
    commands: localClock.commandCount,
    pendingCommands: localClock.pendingCommands.length,
    appliedCommandSequence: localClock.appliedCommandSequence,
    shedEvents: localClock.shedEventCount || 0,
    shedInputPublishes: localClock.shedInputPublishCount || 0,
    shedCommands: localClock.pendingCommands.folded,
    rejectedContextInputs: localClock.rejectedContextInputs || 0,
    heartbeatSilences: localClock.heartbeatSilences || 0,
    heartbeatSilenceMs: Math.round(localClock.heartbeatSilenceMs || 0),
    owedTicks: localPerfRound(fixedClock.owedTicks),
    perfWindow: localPerf.lastWindow,
    flightStep: simulation.flightStepDiagnostics(sessionStepTimingRequest),
    wakeLateP99Ms: timingPercentile(wakeLateTiming, 0.99),
    continueAdmission: continueAdmissionDisposition,
    requiredOutcomes: combatDrawTransport ? { ...requiredOutcomes.getStats(),
      posted: postedOutcomeSequence, postFailures: outcomePostFailures } : null,
    poseTransferPostFailures,
    poseTransferAckTimeouts,
    heartbeatAgeMs: localHeartbeatAgeMs(now, localWallNowMs()),
    heartbeatProductionGapMs: localClock.lastHeartbeatProductionGapMs || 0,
    heartbeatProcessingLagMs: localClock.lastHeartbeatProcessingLagMs || 0,
    backpressured: localClock.backpressured,
    backpressureEpisodes: localClock.backpressureEpisodes,
    backpressureMs: localClock.backpressureTotalMs,
  };
  if (replyDetail) reply.clockDiagnostics.lean = leanDiagnostics();
  publishLeanTurn(reply, replyDetail);
}

function requestAsyncSaveReply() {
  if (!localClock.enabled || localClock.stopped || localClock.saveReplyQueued
    || (localClock.active && localClock.scale > 0 && !simulation.continueAdmissionHeld())) return;
  const generation = localClock.lifecycleGeneration;
  localClock.saveReplyQueued = true;
  let published = false;
  chain = chain.then(async () => {
    if (localClock.stopped || generation !== localClock.lifecycleGeneration
      || (localClock.active && localClock.scale > 0 && !simulation.continueAdmissionHeld()) || !simulation.hasPendingDurable()) return;
    // Force a reply, never a simulation step. The existing reply/ACK coalescer owns ordering.
    await runLocalClockTick(true);
    published = true;
  }).catch((error) => {
    postErrorToMain({ kind: 'error', message: error?.message || String(error), stack: error?.stack || null });
  }).finally(() => {
    localClock.saveReplyQueued = false;
    // Another async save may have settled after the turn drained its payload but before
    // publication finished. Recheck actual queued data; an empty ACK never re-arms this.
    if (published && generation === localClock.lifecycleGeneration && simulation.hasPendingDurable()) requestAsyncSaveReply();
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
  const channel = localClockWakeChannel;
  try {
    if (channel) {
      try { channel.port1.close(); } catch { /* a dead port must not abort the retire */ }
      try { channel.port2.close(); } catch { /* a dead port must not abort the retire */ }
    }
  } finally {
    if (localClockWakeChannel === channel) localClockWakeChannel = null;
  }
}

// The one worker-side retire owner. The shutdown directive and the
// deserialization-error handler both funnel here so every timer, port,
// pending command and the simulation close exactly once, and a throw from
// any single close (port, simulation) cannot strand the rest or the bye.
function retireWorkerRuntime() {
  localClock.stopped = true;
  localClock.active = false;
  if (wireRetry != null) clearTimeout(wireRetry);
  wireRetry = null;
  if (outcomeCreditRetry !== null) clearTimeout(outcomeCreditRetry);
  outcomeCreditRetry = null;
  poseTransferRetry = null;
  poseTransferInFlight = 0;
  poseTransferInFlightStep = 0;
  retryOutcomePost = false;
  retryInputReceiptPost = false;
  pendingContinuePicture = null;
  closePosePort(posePort);
  cancelLocalClockWake();
  closeLocalClockWakeChannel();
  localClock.deadlineMs = 0;
  localClock.pendingCommands.drain();
  localClock.pendingCommandSequence = 0;
  try { simulation?.shutdown(); } catch { /* the bye/report path must still complete */ }
  simulation = null;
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
    || localClock.scale <= 0 || localClock.wake !== null || simulation.continueAdmissionHeld()) return;
  const now = localNowMs();
  // Include authoritative work since the last batch began. If that work itself left a whole
  // tick owed, yield to one new task promptly instead of waiting another fixed interval.
  const easing = pacingRamp.active(now);
  const pace = easing || localClock.scale < 1 ? pacingRamp.value(now) : localClock.scale;
  const pendingDebt = fixedClock.accumulator
    + localElapsedSeconds(now - localClock.anchorMs) * pacingRamp.average(localClock.anchorMs, now);
  const hasWholeDebt = pendingDebt + 1e-12 >= LOCAL_FIXED_DT;
  const slowPace = localClock.scale < 1 || pace < 1;
  let delayMs = 0;
  if (!hasWholeDebt) {
    if (slowPace) {
      // Wake when the next fixed step is owed. A fixed 60 Hz wall grid would alternate
      // between single and double intervals at 0.7x and pack empty turns in between.
      delayMs = Math.ceil((LOCAL_FIXED_DT - pendingDebt) * 1000 / Math.max(pace, 0.02));
      // While easing, the rate changes under the wake: look again within one tick so the ease
      // lands as many small steps, never one late step after a 167 ms sleep at 0.1x.
      if (easing) delayMs = Math.min(delayMs, Math.ceil(LOCAL_FIXED_DT * 1000));
    } else {
      localClock.deadlineMs = nextLocalClockDeadline(localClock.deadlineMs, now);
      delayMs = Math.max(0, localClock.deadlineMs - now);
    }
  }
  // A timed effect can expire before its slow pace would owe another fixed step.
  const holdDeadline = nextTimeEffectDeadline(simulation.host.state);
  delayMs = Math.min(delayMs, Math.max(0, Math.ceil(holdDeadline - now)));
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
    observeTiming(wakeLateTiming, localClock.lastWakeLateMs);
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

function releaseWorkerTimeHold(deadline) {
  refreshLocalClockScale(undefined, deadline);
}

function expireWorkerTimeHolds(now) {
  expireTimeEffectHolds(simulation.host.state, now, releaseWorkerTimeHold);
}

function refreshLocalClockScale(fallback, deadline) {
  const authoritative = simulation.effectiveTimeScale();
  const next = Number.isFinite(authoritative) ? authoritative
    : Number.isFinite(fallback) ? Math.max(0, fallback) : localClock.scale;
  if (next === localClock.scale) return;
  if (next > 0 && localClock.scale > 0) {
    // Close the elapsed interval at the previous rate before starting the new one.
    // A live ramp keeps its owed steps, deadline, and heartbeat history.
    const now = Math.max(localClock.anchorMs, deadline ?? localNowMs());
    if (localClock.active && localClock.anchorMs > 0 && !simulation.continueAdmissionHeld()) {
      accrueLocalClockElapsed(now - localClock.anchorMs, now);
    }
    if ((next < 1 || localClock.scale < 1) && localClock.wake?.dueAtMs > now) {
      cancelLocalClockWake();
    }
    localClock.anchorMs = now;
    pacingRamp.retarget(next, readTimeEaseMs(simulation.host.state), now);
  } else {
    resetLocalClockTiming();
    pacingRamp.reset(next);
  }
  localClock.scale = next;
}

async function handleLocalClockControl(msg) {
  if (!localClock.enabled || localClock.stopped) return;
  if (Number.isSafeInteger(msg.lifecycleGeneration) && msg.lifecycleGeneration < localClock.lifecycleGeneration) return;
  const wasAdvancingInSameLife = msg.lifecycleGeneration === localClock.lifecycleGeneration
    && localClock.active && localClock.scale > 0 && !simulation.continueAdmissionHeld();
  acceptDrawAdmission(msg);
  localClock.generation = Number.isSafeInteger(msg.generation) ? msg.generation : localClock.generation + 1;
  advanceInputContext(msg.lifecycleGeneration);
  applyWorkerTimeEffects(msg);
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

function applyWorkerTimeEffects(msg) {
  const now = localNowMs();
  expireWorkerTimeHolds(now);
  if (msg.timeEffectsSnapshot) {
    simulation.applyPresentationTimeEffects(msg.timeEffectsSnapshot, localClock.lifecycleGeneration);
    expireWorkerTimeHolds(now);
  }
  refreshLocalClockScale(msg.timeScale);
}

function commandIsInstantTelekinesisEdge(env) {
  return !!env && env.t === 'dom' && isInstantTelekinesisEdge(env.p && env.p.d);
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
  applyWorkerTimeEffects(msg);
  if (Number.isSafeInteger(msg.commandSequence)) {
    localClock.pendingCommandSequence = Math.max(localClock.pendingCommandSequence, msg.commandSequence);
  }
  if (Array.isArray(msg.commands)) {
    for (const env of msg.commands) localClock.pendingCommands.push(env);
  }
  // Almost-frozen time (telekinesis): a fire or cancel edge must be read by the sim this frame,
  // not after a ~555 ms tick interval. Close the elapsed interval at the eased rate, raise the
  // owed time to exactly one tick, and drop the sleeping wake so the tick runs now.
  if (localClock.active && localClock.scale > 0 && !simulation.continueAdmissionHeld() && Array.isArray(msg.commands)
      && msg.commands.some(commandIsInstantTelekinesisEdge)) {
    const now = localNowMs();
    if (nextTimeEffectDeadline(simulation.host.state) === Infinity
      && pacingRamp.value(now) < INSTANT_EDGE_PACING_BELOW) {
      if (localClock.anchorMs > 0) accrueLocalClockElapsed(now - localClock.anchorMs, now);
      localClock.anchorMs = now;
      fixedClock.pullNextTick(now, pacingRamp);
      cancelLocalClockWake();
    }
  }
  const explicitSteps = Number.isSafeInteger(msg.steps) ? msg.steps : 0;
  // A command arriving while the autonomous clock is active can join the next
  // fixed-step tick. Calling runLocalClockTick(true) here made every rAF cursor
  // projection and input batch pay a second zero-step whole-host pack. Paused
  // or inactive clocks still flush immediately so menus, load/boot RPCs, and
  // lifecycle transitions cannot wait on a timer that is intentionally off.
  if (!localClock.active || localClock.scale <= 0 || simulation.continueAdmissionHeld() || explicitSteps > 0
      || localClock.pendingCommands.length >= LOCAL_PENDING_COMMAND_LIMIT || msg.continueAdmissionReady != null) {
    await runLocalClockTick(true, explicitSteps, msg.continueAdmissionReady);
  }
  scheduleLocalClock();
}

async function dispatchDirective(msg) {
  if (directiveDecodeFailed) return true;
  // Claim the realm before the first await. Even a failed init may have
  // installed native state or system bindings. Retry needs a new worker.
  // Rejecting a duplicate must never shut down the incumbent in the catch.
  if (msg.kind === 'init' && initClaimed) {
    closePosePort(msg.posePort);
    try { msg.savePort?.close(); } catch { /* rejected below regardless */ }
    try { msg.playerProfile?.port?.close(); } catch { /* rejected below regardless */ }
    postErrorToMain({
      kind: 'error', seq: msg.seq, message: 'sim worker already initialized or retired',
      nativeReceipt: { attemptId: msg.attemptId ?? msg.seq, incarnation: msg.incarnation },
    });
    return false;
  }
  try {
    if (msg.kind === 'prepare') {
      await prepareWorkerModules(msg.door);
      self.postMessage({ kind: 'prepared', seq: msg.seq });
    } else if (msg.kind === 'init') {
      initClaimed = true;
      // Check the release before constructing native state. Only the loader sees shared bytes.
      const { modelTruthCensusBytes, modelTruthCensusDigest, ...init } = msg;
      const digest = await installModelTruthCensusBytes(modelTruthCensusBytes, modelTruthCensusDigest);
      await initializePhysicsModules(msg.physicsModules);
      // Simulation publishes authored source strings; locale selection belongs to the main
      // presentation owner. Optional keyed catalogs must not delay this realm's init.
      simulation = createWorkerSimulation();
      if (pendingSavePort !== undefined) {
        msg.savePort?.close();
        msg.savePort = pendingSavePort;
        pendingSavePort = undefined;
      }
      combatDrawTransport = msg.clockMode === 'worker-local'
        && ['shared', 'transfer'].includes(msg.combatDrawTransport)
        ? msg.combatDrawTransport : null;
      workerIncarnation = msg.incarnation ?? null;
      workerAttemptId = msg.attemptId ?? msg.seq ?? null;
      acceptDrawAdmission(msg);
      appendCombatActorRows = combatDrawTransport ? createRepresentativeCombatActorWriter() : null;
      laneProgress.bind(msg.progressWord);
      const result = await simulation.init({ ...init, savePort: msg.savePort, combatDrawTransport, saveWriterFailed });
      if (combatDrawTransport) result.combatDrawPackets = COMBAT_DRAW_PACKET_SCHEMA;
      localClock.enabled = msg.clockMode === 'worker-local';
      localClock.extendedFlightTiming = msg.extendedFlightTiming === true;
      localClock.lifecycleGeneration = Number.isSafeInteger(msg.generation) ? msg.generation : 0;
      const leanTransport = configureLeanTransport(msg);
      poseWriter = transferRoster ? renderTableWriter
        : localClock.enabled && !renderTableWriter ? createPoseTableWriter(msg.poseTable || null) : null;
      recycledRoster = poseTransferRetry = null;
      poseTransferInFlight = 0;
      poseTransferInFlightStep = 0;
      if (msg.posePort) {
        posePort = msg.posePort;
        posePort.onmessage = (event) => {
          if (event?.data?.kind === 'lanePing') answerLanePing(event.data, posePort);
          else if (event?.data?.kind === 'requiredOutcomeAck') releaseRequiredCombatOutcomes(event.data);
          else if (event?.data?.kind === 'renderTableExpansionReady') acceptRenderTableExpansion(event.data);
          else if (event?.data?.kind === 'renderTableExpansionFailed') failRenderTableExpansion(event.data);
          else if (event?.data?.kind === 'renderTableExpansionActivated') activateRenderTableExpansion(event.data);
          else if (event?.data) releasePoseTableTransfer(event.data);
        };
      }
      localClock.stopped = false;
      localClock.scale = Number.isFinite(msg.timeScale) ? Math.max(0, msg.timeScale) : 0;
      pacingRamp.reset(localClock.scale);
      refreshLocalClockScale(msg.timeScale);
      localClock.anchorMs = localNowMs();
      localClock.deadlineMs = 0;
      // Only advertise a roster once its render table has bound successfully.
      if (msg.clockMode === 'worker-local') result.leanTransport = leanTransport;
      postJournalReply({ kind: 'ready', seq: msg.seq, ...result, ...expansionTag(), modelTruthCensusDigest: digest }, result.initRebuild?.pack);
    } else if (msg.kind === 'clockControl') {
      await handleLocalClockControl(msg);
    } else if (msg.kind === 'clockCommand') {
      await handleLocalClockCommand(msg);
    } else if (msg.kind === 'tick') {
      const reply = await simulation.tick(msg);
      reply.kind = 'tickDone';
      reply.seq = msg.seq;
      reply.sendNs = Number(nowNs());
      if (!localClock.stopped) postJournalReply(reply, reply.pack);
    } else if (msg.kind === 'finalize') {
      const result = await simulation.finalize();
      self.postMessage({ kind: 'done', seq: msg.seq, ...result });
    } else if (msg.kind === 'shutdown') {
      initClaimed = true;
      retireWorkerRuntime();
      self.postMessage({ kind: 'bye', seq: msg.seq });
      return true;
    }
  } catch (error) {
    // The transfer is already complete even if census or simulation init
    // failed before the worker installed its port handler.
    if (msg?.kind === 'init') {
      closePosePort(msg.posePort);
      if (!simulation) {
        try { msg.savePort?.close(); } catch { /* the error below still reports */ }
        try { msg.playerProfile?.port?.close(); } catch { /* the error below still reports */ }
      }
      try { pendingSavePort?.close(); } catch { /* the error below still reports */ }
      pendingSavePort = undefined;
      try { simulation?.shutdown(); } catch { /* the error below still reports */ }
      simulation = null;
    }
    postErrorToMain({
      kind: 'error',
      seq: msg && msg.seq,
      nativeReceipt: msg?.kind === 'init'
        ? { attemptId: msg.attemptId ?? msg.seq, incarnation: msg.incarnation } : undefined,
      message: error && error.message ? error.message : String(error),
      stack: error && error.stack ? String(error.stack) : null,
    });
  }
  return false;
}

self.onmessage = (event) => {
  if (directiveDecodeFailed) return;
  const msg = event && event.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.kind === 'saveWriterFailed') {
    // A directive can itself be awaiting a save. Do not queue behind it.
    saveWriterFailed = true;
    simulation?.failSaveWriter();
    return;
  }
  if (msg.kind === 'savePort') {
    if (localClock.stopped) {
      try { msg.savePort?.close(); } catch { /* already gone */ }
      return;
    }
    // Recovery must also bypass the directive awaiting the quit save.
    saveWriterFailed = false;
    if (simulation) simulation.attachSaveWriter(msg.savePort);
    else {
      // Init may still be preparing the native modules.
      pendingSavePort?.close();
      pendingSavePort = msg.savePort;
    }
    return;
  }
  if (msg.kind === 'lanePing') {
    answerLanePing(msg, self);
    return;
  }
  if (msg.kind === 'eventJournalRead') {
    lean.publisher?.producer.noteTransferRead(msg.nextSeq);
    return;
  }
  if (msg.kind === 'poseTableAck') {
    releasePoseTableTransfer(msg);
    return;
  }
  if (msg.kind === 'requiredOutcomeAck') {
    releaseRequiredCombatOutcomes(msg);
    return;
  }
  if (msg.kind === 'renderTableExpansionReady') {
    acceptRenderTableExpansion(msg);
    return;
  }
  if (msg.kind === 'renderTableExpansionFailed') {
    failRenderTableExpansion(msg);
    return;
  }
  if (msg.kind === 'renderTableExpansionActivated') {
    activateRenderTableExpansion(msg);
    return;
  }
  if (msg.kind === 'laneFlightTiming') {
    if (localClock.stopped) return;
    const fromMs = msg.fromEpochMs - performance.timeOrigin;
    const toMs = msg.toEpochMs - performance.timeOrigin;
    const budgetMs = localClock.extendedFlightTiming ? 120_000 : 60_000;
    const valid = Number.isFinite(fromMs) && Number.isFinite(toMs) && fromMs >= 0
      && fromMs < toMs && toMs - fromMs <= budgetMs && toMs <= localNowMs() + 1_000;
    self.postMessage({ kind: 'laneFlightTiming', seq: msg.seq, timing: valid && simulation ? simulation.flightStepDiagnostics({ fromMs, toMs }) : null });
    return;
  }
  if (msg.kind === 'laneHeartbeat') {
    if (localClock.stopped) return;
    const now = localNowMs();
    const sentAtMs = Number(msg.sentAtMs);
    const stamped = Number.isFinite(sentAtMs) && sentAtMs > 0
      && msg.clockKind === localHeartbeatClockKind();
    noteFrameHeartbeat(now, stamped ? sentAtMs : 0);
    if (Number.isSafeInteger(msg.motionSampleId)) {
      // A diagnostic sample must not move the worker clock.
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
        retainedRows: 0,
        replySequence: localClock.replySequence,
        shedInputPublishes: localClock.shedInputPublishCount || 0,
      });
    }
    return;
  }
  // A dispatch that throws (a dead main port mid-reply) must not poison the
  // chain: every later directive would silently never run.
  chain = chain.then(() => dispatchDirective(msg)).catch(() => {});
};

self.onmessageerror = () => {
  if (directiveDecodeFailed) return;
  directiveDecodeFailed = true;
  retireWorkerRuntime();
  // A lost directive has no sequence to acknowledge. Tell main on the same channel
  // that carries boot and ready.
  try {
    self.postMessage({ kind: 'error', message: 'sim worker directive deserialization failed' });
  } finally {
    self.close();
  }
};

self.postMessage({ kind: 'boot', workerDataPresent: false, physicsBuild: PHYSICS_BUILD });
