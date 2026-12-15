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
import { createLeanTurnPublisher } from '../../src/core/leanTurnPublish.js';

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

  const ready = {
    enabled: producer !== null, ringMode, renderTable: writer !== null,
    renderRoster: writer !== null, transferRoster: false, initError, tableError,
  };
  const publisher = producer ? createLeanTurnPublisher(producer) : null;

  let lastPublishedSimTime = null;
  function onStep(state, journal, stepPhase) {
    // Frozen keepalive steps reach this callback so hosts can consume their
    // scheduled slot; they publish no new picture. The simTime check keeps
    // that true through wrappers that forward only the state.
    if (stepPhase === 'keepalive' || state.simTime === lastPublishedSimTime) return;
    lastPublishedSimTime = state.simTime;
    if (writer) {
      try {
        writer.writeTick(state, state.tick, state.simTime, Date.now());
      } catch (_) { /* the picture feed never breaks a test step */ }
    }
    if (host && Array.isArray(host.pendingEvents)) publisher?.boundaries.push(host.pendingEvents.length, state.tick);
  }

  function publish(reply, { detail = true, deliver = null } = {}) {
    const message = publisher?.publish(reply, detail) ?? null;
    if (message) deliver?.(message);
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
