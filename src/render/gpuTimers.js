// Capability-gated asynchronous GPU timer queries for frame-pacing attribution.
//
// Uses EXT_disjoint_timer_query_webgl2 (or the WebGL1 equivalent) with delayed readback.
// Never spins on getQueryParameter; unsupported platforms report status "unavailable".

import { createTimingHistogram, observeTiming, timingPercentile } from '../core/timingHistogram.js';
import { wallNowMs as now } from '../core/wallNow.js';

const RING_N = 64;
const MAX_PENDING = 48;
const TERMINAL_N = 128;
const SPLIT_N = 16;
const SPLIT_GROUPS = ['shadow', 'world', 'ao', 'atmosphere', 'bloom', 'composite', 'total'];
const TOTAL = SPLIT_GROUPS.length - 1;
const SPLIT_GROUP_BY_LABEL = new Map([
  ['graphShadow', 0], ['graphNormalShadow', 0],
  ['graphScene', 1], ['bloomScene', 1], ['drawPreparedFrame', 1],
  ['graphNormal', 2], ['graphAo', 2],
  ['graphAtmosphere', 3], ['nocturneAtmosphere', 3],
  ['graphBloom', 4], ['bloomDownsample', 4], ['bloomUpsample', 4],
  ['graphComposite', 5], ['graphDistortion', 5], ['bloomComposite', 5], ['weaponDistortion', 5],
]);
const LABEL_POOL = Object.freeze([
  'drawPreparedFrame',
  'bloomScene',
  'bloomDownsample',
  'bloomUpsample',
  'bloomComposite',
]);

function createRing() {
  return {
    values: new Float64Array(RING_N),
    head: 0,
    count: 0,
    last: 0,
    max: 0,
    total: 0,
  };
}

function sampleRing(ring, ms) {
  if (!Number.isFinite(ms) || ms < 0) return;
  if (ring.count === RING_N) ring.total -= ring.values[ring.head];
  else ring.count++;
  ring.values[ring.head] = ms;
  ring.total += ms;
  ring.head = (ring.head + 1) % RING_N;
  ring.last = ms;
  if (ms > ring.max) ring.max = ms;
}

function reportRing(ring) {
  return {
    last: ring.last,
    avg: ring.count ? ring.total / ring.count : 0,
    max: ring.max,
    samples: ring.count,
  };
}

function detectTimerExtension(gl) {
  if (!gl) return { available: false, status: 'unavailable', reason: 'no-gl', ext: null, webgl2: false };
  const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
  if (isWebGL2) {
    const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    if (ext) {
      return {
        available: true,
        status: 'available',
        reason: null,
        ext,
        webgl2: true,
        TIME_ELAPSED: ext.TIME_ELAPSED_EXT,
        QUERY_RESULT: gl.QUERY_RESULT,
        QUERY_RESULT_AVAILABLE: gl.QUERY_RESULT_AVAILABLE,
        GPU_DISJOINT: ext.GPU_DISJOINT_EXT,
        createQuery: () => gl.createQuery(),
        deleteQuery: (q) => gl.deleteQuery(q),
        beginQuery: (target, q) => gl.beginQuery(target, q),
        endQuery: (target) => gl.endQuery(target),
        getQueryParameter: (q, pname) => gl.getQueryParameter(q, pname),
        getParameter: (pname) => gl.getParameter(pname),
      };
    }
  }
  // WebGL1 path (or WebGL2 without the webgl2-specific timer ext).
  const ext = gl.getExtension('EXT_disjoint_timer_query');
  if (ext) {
    return {
      available: true,
      status: 'available',
      reason: null,
      ext,
      webgl2: false,
      TIME_ELAPSED: ext.TIME_ELAPSED_EXT,
      QUERY_RESULT: ext.QUERY_RESULT_EXT,
      QUERY_RESULT_AVAILABLE: ext.QUERY_RESULT_AVAILABLE_EXT,
      GPU_DISJOINT: ext.GPU_DISJOINT_EXT,
      createQuery: () => ext.createQueryEXT(),
      deleteQuery: (q) => ext.deleteQueryEXT(q),
      beginQuery: (target, q) => ext.beginQueryEXT(target, q),
      endQuery: (target) => ext.endQueryEXT(target),
      getQueryParameter: (q, pname) => ext.getQueryObjectEXT(q, pname),
      getParameter: (pname) => gl.getParameter(pname),
    };
  }
  return {
    available: false,
    status: 'unavailable',
    reason: isWebGL2 ? 'missing-EXT_disjoint_timer_query_webgl2' : 'missing-EXT_disjoint_timer_query',
    ext: null,
    webgl2: isWebGL2,
  };
}

/**
 * Create a GPU timer set bound to a live WebGL context.
 * @param {WebGLRenderingContext|WebGL2RenderingContext} gl
 * @returns {object} timer API
 */
export function createGpuTimers(gl) {
  const cap = detectTimerExtension(gl);
  const rings = Object.create(null);
  for (const label of SPLIT_GROUP_BY_LABEL.keys()) rings[label] = createRing();

  let enabled = false;
  let status = cap.available ? 'available' : 'unavailable';
  let lastDisjoint = false;
  let lastInvalidation = null;
  const splitRows = Array.from({ length: SPLIT_N }, () => new Float32Array(SPLIT_GROUPS.length));
  const splitSeqs = new Float64Array(SPLIT_N);
  const splitSum = new Float64Array(SPLIT_GROUPS.length);
  const splitMax = new Float64Array(SPLIT_GROUPS.length);
  const splitCount = new Float64Array(SPLIT_GROUPS.length);
  const byMode = new Map();
  let splitHead = 0;
  let frameTotalSeqValue = 0;
  let lastSubmittedSeq = 0;
  let lastSubmittedDisplayId = 0;
  // At most MAX_PENDING old frames can own queries while one current frame is open.
  const freeFrames = Array.from({ length: MAX_PENDING + 1 }, () => ({
    seq: 0, displayId: 0, modeTimings: null, awaiting: 0, closed: false, failed: false,
    values: new Float32Array(SPLIT_GROUPS.length),
  }));
  let freeFrameCount = freeFrames.length;
  let openFrame = null;
  let activeSlot = null;
  let nextQueryId = 1;
  let submissionsPaused = false;
  let abandoned = false;
  let disposed = false;
  const free = new Array(MAX_PENDING);
  let freeCount = 0;
  const pending = new Array(MAX_PENDING);
  let pendingFirst = 0;
  let pendingCount = 0;
  const freeSlots = Array.from({ length: MAX_PENDING + 1 }, () => ({
    id: 0, label: '', displayFrameId: null, renderFrameId: null, simTick: null,
    frame: null, query: null, issued: false,
  }));
  let freeSlotCount = freeSlots.length;
  const terminalRing = Array.from({ length: TERMINAL_N }, () => ({}));
  let terminalHead = 0;
  let terminalCount = 0;
  const queryCounts = {
    attempted: 0,
    issued: 0,
    completed: 0,
    dropped: 0,
    rejected: 0,
  };

  function nextId() {
    if (nextQueryId > Number.MAX_SAFE_INTEGER) {
      throw new Error('GPU timer query identity exhausted');
    }
    return nextQueryId++;
  }

  function openGpuFrame(origin, mode) {
    if (!enabled || submissionsPaused || openFrame || !origin?.renderFrameId) return;
    poll();
    const frame = freeFrames[--freeFrameCount];
    frame.seq = origin.renderFrameId;
    frame.displayId = origin.displayFrameId;
    // A query may return after a door switch. Timestamp the mode at submission.
    if (mode && !byMode.has(mode)) byMode.set(mode, SPLIT_GROUPS.map(() => createTimingHistogram()));
    frame.modeTimings = byMode.get(mode);
    frame.awaiting = 0;
    frame.closed = false;
    frame.failed = false;
    frame.values.fill(-1);
    openFrame = frame;
  }

  function publishFrameIfReady(frame) {
    if (!frame.closed || frame.awaiting !== 0) return;
    if (!frame.failed && frame.values[TOTAL] >= 0) {
      splitRows[splitHead].set(frame.values);
      splitSeqs[splitHead] = frame.seq;
      splitHead = (splitHead + 1) % SPLIT_N;
      frameTotalSeqValue++;
      for (let i = 0; i < SPLIT_GROUPS.length; i++) {
        const ms = frame.values[i];
        if (ms < 0) continue;
        if (frame.modeTimings) observeTiming(frame.modeTimings[i], ms);
        splitSum[i] += ms;
        splitMax[i] = Math.max(splitMax[i], ms);
        splitCount[i]++;
      }
    }
    freeFrames[freeFrameCount++] = frame;
  }

  function closeGpuFrame(submitted) {
    const frame = openFrame;
    if (!frame) return;
    openFrame = null;
    if (submitted) {
      lastSubmittedSeq = frame.seq;
      lastSubmittedDisplayId = frame.displayId;
    } else {
      frame.failed = true;
    }
    frame.closed = true;
    publishFrameIfReady(frame);
  }

  function acquireSlot(label, origin) {
    queryCounts.attempted++;
    const slot = freeSlots[--freeSlotCount];
    slot.id = nextId();
    slot.label = String(label);
    slot.issued = false;
    const displayId = origin?.displayFrameId;
    const renderId = origin?.renderFrameId;
    const simTick = origin?.simTick;
    const valid = Number.isSafeInteger(displayId) && displayId > 0
      && Number.isSafeInteger(renderId) && renderId > 0
      && Number.isSafeInteger(simTick) && simTick >= 0;
    slot.displayFrameId = valid ? displayId : null;
    slot.renderFrameId = valid ? renderId : null;
    slot.simTick = valid ? simTick : null;
    slot.frame = openFrame?.seq === renderId ? openFrame : null;
    if (slot.frame) slot.frame.awaiting++;
    return slot;
  }

  function pushTerminal(slot, terminalState, elapsedMs = null, reason = null) {
    const entry = terminalRing[terminalHead];
    entry.queryId = slot.id;
    entry.label = slot.label;
    entry.state = terminalState;
    entry.displayFrameId = slot.displayFrameId;
    entry.renderFrameId = slot.renderFrameId;
    entry.simTick = slot.simTick;
    entry.elapsedMs = elapsedMs;
    entry.reason = reason;
    terminalHead = (terminalHead + 1) % TERMINAL_N;
    if (terminalCount < TERMINAL_N) terminalCount++;
    if (terminalState === 'completed') queryCounts.completed++;
    else if (slot.issued) queryCounts.dropped++;
    else queryCounts.rejected++;
    if (terminalState !== 'completed') {
      lastInvalidation = terminalState;
      status = terminalState;
    }
    const frame = slot.frame;
    if (frame) {
      if (terminalState === 'completed') {
        const group = SPLIT_GROUP_BY_LABEL.get(slot.label);
        if (group !== undefined) frame.values[group] = Math.max(0, frame.values[group]) + elapsedMs;
        frame.values[TOTAL] = Math.max(0, frame.values[TOTAL]) + elapsedMs;
      } else {
        frame.failed = true;
      }
      frame.awaiting--;
      publishFrameIfReady(frame);
    }
    slot.query = null;
    slot.frame = null;
    freeSlots[freeSlotCount++] = slot;
  }

  function terminalSnapshot() {
    const out = [];
    const start = (terminalHead - terminalCount + TERMINAL_N) % TERMINAL_N;
    for (let i = 0; i < terminalCount; i++) {
      out.push(Object.freeze({ ...terminalRing[(start + i) % TERMINAL_N] }));
    }
    return out;
  }

  function acquireQuery() {
    if (freeCount) {
      const query = free[--freeCount];
      free[freeCount] = null;
      return query;
    }
    try { return cap.createQuery(); } catch (_) { return null; }
  }

  function releaseQuery(query) {
    if (!query) return;
    if (freeCount < MAX_PENDING) free[freeCount++] = query;
    else {
      try { cap.deleteQuery(query); } catch (_) { /* ignore */ }
    }
  }

  function deleteQuery(query) {
    if (!query) return;
    try { cap.deleteQuery(query); } catch (_) { /* ignore */ }
  }

  function terminateIssued(slot, terminalState, reason = null) {
    deleteQuery(slot.query);
    slot.query = null;
    pushTerminal(slot, terminalState, null, reason);
  }

  function takePending() {
    const slot = pending[pendingFirst];
    pending[pendingFirst] = null;
    pendingFirst = (pendingFirst + 1) % MAX_PENDING;
    pendingCount--;
    return slot;
  }

  function poll() {
    if (!cap.available || abandoned || disposed) return;
    // Non-blocking: only harvest queries that already report RESULT_AVAILABLE.
    // Disjoint invalidates in-flight results; drop them and mark status.
    let disjoint = false;
    try {
      disjoint = !!cap.getParameter(cap.GPU_DISJOINT);
    } catch (_) {
      disjoint = false;
    }
    if (disjoint) {
      lastDisjoint = true;
      lastInvalidation = 'disjoint';
      status = 'disjoint';
      if (activeSlot) {
        const slot = activeSlot;
        activeSlot = null;
        try { cap.endQuery(cap.TIME_ELAPSED); } catch (_) { /* invalid query is dropped below */ }
        terminateIssued(slot, 'disjoint', 'GPU_DISJOINT_EXT');
      }
      while (pendingCount) terminateIssued(takePending(), 'disjoint', 'GPU_DISJOINT_EXT');
      return;
    }

    // Harvest from the front only while results are ready (preserve order, no spin).
    while (pendingCount) {
      const slot = pending[pendingFirst];
      let available = false;
      try {
        available = !!cap.getQueryParameter(slot.query, cap.QUERY_RESULT_AVAILABLE);
      } catch (_) {
        terminateIssued(takePending(), 'result-read-error');
        continue;
      }
      if (!available) break;
      takePending();
      let ns;
      try {
        ns = Number(cap.getQueryParameter(slot.query, cap.QUERY_RESULT));
      } catch (_) {
        terminateIssued(slot, 'result-read-error');
        continue;
      }
      if (!Number.isFinite(ns) || ns <= 0) {
        terminateIssued(slot, Number.isFinite(ns) ? 'zero-result' : 'result-read-error');
        continue;
      }
      releaseQuery(slot.query);
      slot.query = null;
      // TIME_ELAPSED is nanoseconds.
      const ms = ns / 1e6;
      const ring = rings[slot.label] || (rings[slot.label] = createRing());
      sampleRing(ring, ms);
      pushTerminal(slot, 'completed', ms);
      if (!lastInvalidation) status = 'ok';
    }
    if (!pendingCount && !lastInvalidation && queryCounts.completed > 0) status = 'ok';
  }

  function begin(label, origin) {
    if (!enabled || !cap.available || abandoned || disposed || !label || submissionsPaused) return false;
    const slot = acquireSlot(label, origin);
    if (slot.renderFrameId === null) {
      pushTerminal(slot, 'invalid-origin', null, 'display/render/sim origin is required');
      return false;
    }
    if (activeSlot) {
      // Nested begins are not supported. Refuse the nested begin without ending
      // or dropping the active outer query (outer end() remains responsible).
      pushTerminal(slot, 'nested-refused');
      return false;
    }
    if (!openFrame) poll();
    if (pendingCount >= MAX_PENDING) {
      pushTerminal(slot, 'backpressure');
      return false;
    }
    const query = acquireQuery();
    if (!query) {
      pushTerminal(slot, 'query-create-error');
      return false;
    }
    slot.query = query;
    try {
      cap.beginQuery(cap.TIME_ELAPSED, query);
      slot.issued = true;
      queryCounts.issued++;
      activeSlot = slot;
      return true;
    } catch (_) {
      deleteQuery(query);
      slot.query = null;
      pushTerminal(slot, 'query-begin-error');
      return false;
    }
  }

  function end() {
    if (!activeSlot) return false;
    const slot = activeSlot;
    activeSlot = null;
    try {
      cap.endQuery(cap.TIME_ELAPSED);
    } catch (_) {
      terminateIssued(slot, 'query-end-error');
      return false;
    }
    pending[(pendingFirst + pendingCount) % MAX_PENDING] = slot;
    pendingCount++;
    // Opportunistic non-blocking harvest of older queries.
    if (!openFrame) poll();
    return true;
  }

  function reset() {
    for (const label of Object.keys(rings)) {
      const ring = rings[label];
      ring.values.fill(0);
      ring.head = 0;
      ring.count = 0;
      ring.last = 0;
      ring.max = 0;
      ring.total = 0;
    }
    terminalHead = 0;
    terminalCount = 0;
    const unresolvedCount = pendingCount + (activeSlot ? 1 : 0);
    queryCounts.attempted = unresolvedCount;
    queryCounts.issued = unresolvedCount;
    queryCounts.completed = 0;
    queryCounts.dropped = 0;
    queryCounts.rejected = 0;
    lastDisjoint = false;
    lastInvalidation = null;
    submissionsPaused = false;
    status = cap.available ? (enabled ? 'ok' : 'available') : 'unavailable';
    closeGpuFrame(false);
    if (activeSlot) {
      try { cap.endQuery(cap.TIME_ELAPSED); } catch (_) { /* ignore */ }
      terminateIssued(activeSlot, 'reset', 'unresolved query at capture reset');
      activeSlot = null;
    }
    while (pendingCount) terminateIssued(takePending(), 'reset', 'unresolved query at capture reset');
  }

  /**
   * Drop all query references without calling end/delete.
   * Use on WebGL context loss — the GL objects are already dead; calling
   * endQuery/deleteQuery on a lost context is unsafe and rejected by policy.
   */
  function abandon() {
    enabled = false;
    submissionsPaused = true;
    abandoned = true;
    closeGpuFrame(false);
    if (activeSlot) {
      pushTerminal(activeSlot, 'context-lost');
      activeSlot = null;
    }
    while (pendingCount) pushTerminal(takePending(), 'context-lost');
    free.fill(null);
    freeCount = 0;
    lastDisjoint = false;
    status = 'unavailable';
  }

  function dispose() {
    if (disposed) return;
    // Live-context path only: end/delete GL objects before dropping refs.
    setEnabled(false);
    while (freeCount) {
      const query = free[--freeCount];
      free[freeCount] = null;
      deleteQuery(query);
    }
    disposed = true;
    status = 'unavailable';
  }

  function setEnabled(on) {
    enabled = !!on && cap.available && !abandoned && !disposed;
    if (!enabled) {
      submissionsPaused = false;
      closeGpuFrame(false);
      if (activeSlot) {
        try { cap.endQuery(cap.TIME_ELAPSED); } catch (_) { /* ignore */ }
        const slot = activeSlot;
        activeSlot = null;
        terminateIssued(slot, 'disabled');
      }
      while (pendingCount) terminateIssued(takePending(), 'disabled');
      if (!lastInvalidation) status = cap.available ? 'available' : 'unavailable';
    } else {
      submissionsPaused = false;
      if (!lastInvalidation) status = queryCounts.completed > 0 ? 'ok' : 'no-completed-queries';
    }
    return enabled;
  }

  function pauseSubmissions() {
    if (!enabled || abandoned || disposed) return false;
    submissionsPaused = true;
    return true;
  }

  function resumeSubmissions() {
    if (!enabled || abandoned || disposed) return false;
    submissionsPaused = false;
    return true;
  }

  async function drainPending({ maxPolls = 120, timeoutMs = 2000, yieldFn = null } = {}) {
    pauseSubmissions();
    if (activeSlot) end();
    const pollsLimit = Math.max(1, Math.min(10000, Math.trunc(Number(maxPolls)) || 120));
    const deadline = now() + Math.max(0, Math.min(30000, Number(timeoutMs) || 0));
    const yieldControl = typeof yieldFn === 'function'
      ? yieldFn
      : () => new Promise((resolve) => setTimeout(resolve, 0));
    let polls = 0;
    while (pendingCount && polls < pollsLimit && now() <= deadline) {
      poll();
      polls++;
      if (pendingCount && polls < pollsLimit && now() <= deadline) await yieldControl();
    }
    const timedOut = pendingCount > 0;
    while (pendingCount) terminateIssued(takePending(), 'drain-timeout');
    return { drained: !timedOut, timedOut, polls, pending: pendingCount };
  }

  function reportQueryCounts() {
    return {
      attempted: queryCounts.attempted,
      issued: queryCounts.issued,
      completed: queryCounts.completed,
      pending: pendingCount + (activeSlot ? 1 : 0),
      dropped: queryCounts.dropped,
      rejected: queryCounts.rejected,
    };
  }

  function getCapability() {
    return {
      available: cap.available,
      status: cap.available && !abandoned && !disposed ? status : 'unavailable',
      reason: cap.reason,
      webgl2: !!cap.webgl2,
      extension: cap.available
        ? (cap.webgl2 ? 'EXT_disjoint_timer_query_webgl2' : 'EXT_disjoint_timer_query')
        : null,
      enabled,
      lastDisjoint,
      pending: pendingCount + (activeSlot ? 1 : 0),
      submissionsPaused,
      lastInvalidation,
      queryIdentitySchema: 'spaceface.gpuTimerQueryTerminal.v1',
      queryCounts: reportQueryCounts(),
      nextQueryId,
      labels: LABEL_POOL.slice(),
    };
  }

  function getReport() {
    poll();
    const passes = Object.create(null);
    for (const label of Object.keys(rings)) {
      if (rings[label].count > 0 || LABEL_POOL.includes(label)) {
        passes[label] = reportRing(rings[label]);
      }
    }
    return {
      ...getCapability(),
      captureValid: cap.available
        && !abandoned
        && !disposed
        && lastInvalidation === null
        && queryCounts.completed > 0
        && pendingCount === 0
        && activeSlot === null
        && queryCounts.dropped === 0
        && queryCounts.rejected === 0,
      terminals: terminalSnapshot(),
      passes,
    };
  }

  // Allocation-free reads for the dynamic-resolution feedback loop (renderer.prepareFrame):
  // the newest completed elapsed time of one pass, and how many queries have ever completed
  // (a stalled counter means the value is stale and must not steer resolution).
  function lastMs(label) {
    const ring = rings[label];
    return ring && ring.count > 0 ? ring.last : null;
  }
  function completedCount() {
    return queryCounts.completed;
  }
  function frameTotalMs() {
    return frameTotalSeqValue ? splitRows[(splitHead + SPLIT_N - 1) % SPLIT_N][TOTAL] : 0;
  }
  function frameTotalFrameId() { return splitSeqs[(splitHead + SPLIT_N - 1) % SPLIT_N]; }
  function frameTotalSeq() { return frameTotalSeqValue; }

  // The submit-side render id is known before readback. The completion counter cannot
  // identify this frame because it advances later and skips results the driver drops.
  function submittedSeqForDisplayFrame(displayId) {
    return lastSubmittedDisplayId === displayId ? lastSubmittedSeq : 0;
  }

  // Borrowed row, valid until the next poll. Copy its values into the recorder's own ring.
  function splitForSeq(seq) {
    if (seq > 0) {
      for (let i = 1; i <= SPLIT_N; i++) {
        const slot = (splitHead + SPLIT_N - i) % SPLIT_N;
        if (splitSeqs[slot] === seq) return splitRows[slot];
      }
    }
    return null;
  }

  function getSplitSummary(previous) {
    const passes = {};
    for (let i = 0; i < SPLIT_GROUPS.length; i++) {
      const group = SPLIT_GROUPS[i];
      const old = previous?.[group];
      const samples = splitCount[i] + (old?.samples ?? 0);
      passes[group] = {
        samples,
        avg: samples ? (splitSum[i] + (old ? old.avg * old.samples : 0)) / samples : -1,
        max: samples ? Math.max(splitMax[i], old?.max ?? 0) : -1,
      };
    }
    return passes;
  }

  return {
    openGpuFrame,
    closeGpuFrame,
    submittedSeqForDisplayFrame,
    splitForSeq,
    getSplitSummary,
    getModeSummary() {
      const result = {};
      for (const [mode, timings] of byMode) {
        result[mode] = Object.fromEntries(SPLIT_GROUPS.map((key, i) => {
          const hist = timings[i];
          return [key, { samples: hist.samples, p50: timingPercentile(hist, 0.5),
            p95: timingPercentile(hist, 0.95), p99: timingPercentile(hist, 0.99) }];
        }));
      }
      return result;
    },
    begin,
    end,
    poll,
    lastMs,
    completedCount,
    frameTotalMs,
    frameTotalFrameId,
    frameTotalSeq,
    reset,
    abandon,
    dispose,
    setEnabled,
    pauseSubmissions,
    resumeSubmissions,
    drainPending,
    get enabled() { return enabled; },
    get status() { return status; },
    getCapability,
    getReport,
    LABEL_POOL,
  };
}

export { detectTimerExtension, LABEL_POOL as GPU_TIMER_LABELS };
