/** Commit the authored step and publish its view as separate operations. */
const TIMING_SAMPLE_LIMIT = 4096;
const COMPLETE_STEP_BUDGET_MS = 8;
const COMPLETE = 1;
const KEEPALIVE = 2;
const UNPUBLISHED = 3;

export function createLiveFlightStep({
  step, currentTick, canStep, nativeCompleted, onCommit, publish,
  now = () => globalThis.performance?.now() ?? Date.now(),
}) {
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
  const timingEnds = new Float64Array(TIMING_SAMPLE_LIMIT);
  const timingDurations = new Float64Array(TIMING_SAMPLE_LIMIT);
  const timingPhases = new Uint8Array(TIMING_SAMPLE_LIMIT);
  let timingCount = 0;
  let lastDiscardedEnd = -Infinity;

  function recordTiming(startMs, kind) {
    const endMs = now();
    const slot = timingCount % TIMING_SAMPLE_LIMIT;
    if (timingCount >= TIMING_SAMPLE_LIMIT) lastDiscardedEnd = timingEnds[slot];
    timingCount++;
    timingEnds[slot] = endMs;
    timingDurations[slot] = endMs - startMs;
    timingPhases[slot] = kind;
  }

  function timingWindow(fromMs, toMs) {
    const first = Math.max(0, timingCount - TIMING_SAMPLE_LIMIT);
    const complete = [];
    const keepalive = [];
    let overBudget = 0;
    let unpublished = 0;
    for (let i = first; i < timingCount; i++) {
      const slot = i % TIMING_SAMPLE_LIMIT;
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
      timingSampleLimit: TIMING_SAMPLE_LIMIT,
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
        return 'blockedPhysics';
      }
      coherent = false;
      phase = step(dt, boundary);
      if (phase !== 'gameplay') {
        if (phase === 'keepalive') recordTiming(startMs, KEEPALIVE);
        return phase;
      }
      const tick = currentTick();
      if (!nativeCompleted(tick)) {
        watermarks.missingPhysics++;
        throw new Error(`Native physics did not complete gameplay step ${tick}`);
      }
      if (onCommit) watermarks.resolvedInputSequence = onCommit(tick);
    } catch (error) {
      fault = error instanceof Error ? error : new Error(String(error));
      throw fault;
    }

    watermarks.gameplay++;
    watermarks.physics++;
    coherent = true;
    recordTiming(startMs, publishLatest() ? COMPLETE : UNPUBLISHED);
    return phase;
  }

  function publishLatest() {
    if (!coherent || fault || publishedCommit === watermarks.gameplay) return false;
    try {
      if (!publish(watermarks)) throw new Error('Combat draw publication rejected');
      publishedCommit = watermarks.gameplay;
      watermarks.publication++;
      watermarks.publicationError = null;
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
      ...(window ? timingWindow(window.fromMs, window.toMs) : null),
    }),
  };
}
