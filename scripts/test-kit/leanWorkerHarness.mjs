// Node worker harness for the lean transport. The browser worker is a message handler around
// `createSimHost` plus the lean publish seam (leanTurnPublish.js). A test that wants the real
// main-lane contract around an in-process host uses this: it binds the init's render table and
// event ring the way wholeSimBrowserWorker's configureLeanTransport does, writes a row table on
// every step, and fans one host reply out to ring records + one durable message.
//
// The harness never changes the simulation or the wire format; it only supplies the worker side of
// the transport a test channel would otherwise have to fake. Main applies the records exactly as
// it does for a real worker.
import { createRenderTableWriter } from '../../src/core/renderTable.js';
import { SimEventRingProducer } from '../../src/core/simEventRing.js';
import { buildLeanDurable, LEAN_DURABLE_KIND, writeLeanTurnRecords } from '../../src/core/leanTurnPublish.js';

function errorText(error) {
  return error && error.message ? error.message : String(error);
}

/**
 * `init` is the lane's init directive (it carries the renderTable and eventRing descriptors).
 * `host` is createSimHost()'s internal host object (its `pendingEvents` stamps event boundaries).
 */
export function createLeanWorkerHarness({ init, host }) {
  let writer = null;
  let producer = null;
  let ringMode = null;
  let initError = null;
  let tableError = null;

  if (init?.renderTable) {
    try {
      writer = createRenderTableWriter(init.renderTable);
    } catch (error) {
      tableError = errorText(error);
    }
  }
  const ring = init?.eventRing;
  if (ring) {
    // A shared buffer is the ring; { spillOnly: true } carries every record on the durable message.
    const spillOnly = ring === true || ring.spillOnly === true;
    const buffer = spillOnly ? null : (ring.buffer ?? ring);
    try {
      producer = new SimEventRingProducer(buffer);
      ringMode = buffer ? 'ring' : 'spill';
    } catch (error) {
      initError = errorText(error);
    }
  }

  const ready = { enabled: producer !== null, ringMode, renderTable: writer !== null, initError, tableError };
  const boundaries = [];
  let durableSequence = 0;
  let lastCommandSequence = -1;
  let lastTimeEffectsKey = null;

  function onStep(state) {
    if (writer) {
      try {
        writer.writeTick(state, state.tick, state.simTime, Date.now());
      } catch (_) { /* the picture feed never breaks a test step */ }
    }
    if (host && Array.isArray(host.pendingEvents)) boundaries.push(host.pendingEvents.length, state.tick);
  }

  function publish(reply, { detail = true, deliver = null } = {}) {
    if (!producer) return null;
    const memory = { commandSequence: lastCommandSequence, timeEffectsKey: lastTimeEffectsKey };
    const durable = buildLeanDurable(reply, { detail, memory });
    if (durable) durable.sequence = ++durableSequence;
    const stamps = writeLeanTurnRecords(producer, reply, {
      boundaries: boundaries.splice(0, boundaries.length),
      durableSequence: durable ? durable.sequence : 0,
    });
    lastCommandSequence = memory.commandSequence;
    lastTimeEffectsKey = memory.timeEffectsKey;
    const spill = producer.takeSpill();
    let message = durable;
    if (spill && !message) {
      message = { kind: LEAN_DURABLE_KIND, sequence: 0,
        lifecycleGeneration: Number.isSafeInteger(reply?.lifecycleGeneration) ? reply.lifecycleGeneration : 0,
        tick: reply?.tick, stateTick: reply?.stateTick, simTime: reply?.simTime };
    }
    if (!message) return null;
    message.ringEpoch = producer.epoch;
    message.ringSeqStart = stamps.firstSeq;
    message.ringSeqEvents = stamps.eventsSeq;
    message.ringSeqEnd = stamps.endSeq;
    if (spill) message.spill = spill;
    deliver?.(message);
    return message;
  }

  return { ready, onStep, publish };
}

/**
 * Drive a lean lane's frame pump until the records just published have applied. The budgeted
 * drain applies a few events per frame while flight frames are arriving, so one pump is not
 * enough; a headless fixture has no frames, and this is its frame loop.
 */
export function pumpLane(lane, frames = 4000) {
  for (let i = 0; i < frames; i++) {
    lane.runner.prepareWithoutAdvance();
    const tr = lane.getDiagnostics?.().lean?.transport;
    if (!tr) return i;
    if (!tr.held && tr.durablesQueued === 0 && tr.bufferedEvents === 0 && tr.openTurnRecords === 0
      && (tr.ring?.recordsBehind ?? 0) === 0 && (tr.ring?.pendingSpillBatches ?? 0) === 0) return i;
  }
  return frames;
}
