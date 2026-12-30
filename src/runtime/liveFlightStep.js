/** Commit the authored step and publish its view as separate operations. */
import { createTimingHistogram, observeTiming, timingPercentile } from '../core/timingHistogram.js';

const DEFAULT_TIMING_SAMPLE_LIMIT = 4096;
const COMPLETE_STEP_BUDGET_MS = 8;
const COMPLETE = 1;
const KEEPALIVE = 2;
const UNPUBLISHED = 3;
// One second of flight that nobody could see. By then the page is showing its loading plate over a
// world that is still fighting, so the lane faults and the ordinary restart takes over.
const BLIND_STEP_LIMIT = 60;

export function createLiveFlightStep({
  step, currentTick, canStep, nativeCompleted, onCommit, onBoundary, beforePublish = null, publish,
  pictureHeld = null,
  extendedTiming = false,
  now = () => globalThis.performance?.now() ?? Date.now(),
}) {
  const timingSampleLimit = extendedTiming === true ? 8192 : DEFAULT_TIMING_SAMPLE_LIMIT;
  const watermarks = {
    service: 0,
    gameplay: 0,
    physics: 0,
    publication: 0,
    blockedPhysics: 0,
    missingPhysics: 0,
    publicationFailures: 0,
    publicationError: null,
    resolvedInputSequence: 0,
  };
  let fault = null;
  let publishedCommit = 0;
  let coherent = false;
  let blindSteps = 0;
  const timingEnds = new Float64Array(timingSampleLimit);
  const timingDurations = new Float64Array(timingSampleLimit);
  const timingPhases = new Uint8Array(timingSampleLimit);
  const sessionStepTiming = createTimingHistogram();
  let timingCount = 0;
  let lastDiscardedEnd = -Infinity;

  function recordTiming(startMs, kind) {
    const endMs = now();
    const slot = timingCount % timingSampleLimit;
    if (timingCount >= timingSampleLimit) lastDiscardedEnd = timingEnds[slot];
    timingCount++;
    timingEnds[slot] = endMs;
    const elapsed = endMs - startMs;
    timingDurations[slot] = elapsed;
    timingPhases[slot] = kind;
    if (kind === COMPLETE) observeTiming(sessionStepTiming, elapsed);
  }

  function timingWindow(fromMs, toMs) {
    const first = Math.max(0, timingCount - timingSampleLimit);
    const complete = [];
    const keepalive = [];
    let overBudget = 0;
    let unpublished = 0;
    for (let i = first; i < timingCount; i++) {
      const slot = i % timingSampleLimit;
      const end = timingEnds[slot];
      if (end <= fromMs || end > toMs) continue;
      const elapsed = timingDurations[slot];
      if (timingPhases[slot] === COMPLETE) {
        complete.push(elapsed);
        if (elapsed > COMPLETE_STEP_BUDGET_MS) overBudget++;
      } else if (timingPhases[slot] === KEEPALIVE) {
        keepalive.push(elapsed);
      } else {
        unpublished++;
      }
    }
    complete.sort((a, b) => a - b);
    keepalive.sort((a, b) => a - b);
    const percentile = (sorted, p) => sorted[Math.ceil(sorted.length * p) - 1] ?? null;
    return {
      completeStepSamples: complete.length,
      completeStepMsP50: percentile(complete, 0.50),
      completeStepMsP95: percentile(complete, 0.95),
      completeStepMsP99: percentile(complete, 0.99),
      completeStepMsMax: complete.at(-1) ?? null,
      completeStepBudgetMs: COMPLETE_STEP_BUDGET_MS,
      completeStepOverBudget: overBudget,
      unpublishedSteps: unpublished,
      keepaliveSamples: keepalive.length,
      keepaliveMsP95: percentile(keepalive, 0.95),
      timingSampleLimit,
      timingWindowTruncated: lastDiscardedEnd > fromMs ? 1 : 0,
    };
  }

  function advance(dt, boundary) {
    if (fault) throw fault;
    const startMs = now();
    watermarks.service++;
    let phase;
    try {
      if (canStep && !canStep()) {
        watermarks.blockedPhysics++;
        onBoundary?.(); // commands committed against the last complete world
        return 'blockedPhysics';
      }
      coherent = false;
      phase = step(dt, boundary);
      if (phase !== 'gameplay') {
        onBoundary?.();
        if (phase === 'keepalive') recordTiming(startMs, KEEPALIVE);
        return phase;
      }
      const tick = currentTick();
      if (!nativeCompleted(tick)) {
        watermarks.missingPhysics++;
        throw new Error(`Native physics did not complete gameplay step ${tick}`);
      }
      if (onCommit) watermarks.resolvedInputSequence = onCommit(tick);
      onBoundary?.();
    } catch (error) {
      fault = error instanceof Error ? error : new Error(String(error));
      throw fault;
    }

    watermarks.gameplay++;
    watermarks.physics++;
    coherent = true;
    const published = publishLatest();
    recordTiming(startMs, published ? COMPLETE : UNPUBLISHED);
    // A picture withheld on purpose (a new game's prelude, a table being enlarged) is not a dead feed.
    if (!published && !pictureHeld?.() && ++blindSteps >= BLIND_STEP_LIMIT) {
      fault = new Error(`No picture reached the page for ${blindSteps} steps: ${
        watermarks.publicationError ?? 'the entity journal could not be rebuilt'}`);
      throw fault;
    }
    return phase;
  }

  function publishLatest() {
    if (!coherent || fault || publishedCommit === watermarks.gameplay) return false;
    // Finish any journal rebuild requested by the committed step before the
    // table writes its rows, so pose generations match the current journal.
    // A false answer means there is no roster to draw from yet; a
    // rebuilt-journal error propagates instead of becoming a publish failure.
    if (beforePublish?.() === false) return false;
    try {
      if (!publish(watermarks)) throw new Error('Combat draw publication rejected');
      publishedCommit = watermarks.gameplay;
      watermarks.publication++;
      watermarks.publicationError = null;
      blindSteps = 0;
      return true;
    } catch (error) {
      watermarks.publicationFailures++;
      watermarks.publicationError = String(error?.message ?? error).slice(0, 240);
      return false;
    }
  }

  return {
    advance,
    publishLatest,
    invalidatePublication() { coherent = false; },
    diagnostics: (window = null) => ({
      ...watermarks,
      fault: fault?.message ?? null,
      ...(window?.sessionOnly
        ? { simStepP99Ms: timingPercentile(sessionStepTiming, 0.99) }
        : window ? timingWindow(window.fromMs, window.toMs) : null),
    }),
  };
}
