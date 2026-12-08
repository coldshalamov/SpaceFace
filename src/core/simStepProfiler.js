// Permanent per-system step profiler (master-plan campaign E2).
//
// The authoritative step is a manifest-ordered walk of ~205 systems. `workerLastReplyWork`
// already reports the *total* step cost, but a total cannot rank work: every "optimise the
// hot path" round before this module guessed from source reading. This owns the missing
// layer — per-system wall time per tick plus per-tick allocation — in the realm that
// actually steps (the worker), off by default, exportable as JSON.
//
// Contract:
//   - Disabled = zero cost. Callers branch on `active` once per step; when false nothing
//     below runs and no clock is read.
//   - Enabled = one `now()` pair per executed system, one Map probe per system per tick
//     (stable ids, retained records), plus one heap sample per tick. Measured overhead on
//     the 150-body Crucible round is reported in the campaign STATUS file.
//   - Sampling: `sampleEvery` strides which ticks are measured so a permanent always-on
//     deployment can pay 1/N. Quartile statistics are over the measured ticks only.
//   - Basis labels: per-system `meanMs`/p50/p95/p99/max are per CALL (a 2 Hz calendar owner only
//     has rows for the ticks it ran); `meanMsPerTick` amortises over measured ticks. The step row
//     is per TICK. Consumers must not compare a calendar row's per-call mean with a table row's
//     per-tick mean without using the label.
//   - Both realms: the worker lane (`createAuthoritativeStepper`), the main-lane registry
//     (`createSimulation.registry.step`) and Node harnesses share this one implementation.
//
// Allocation is read from the realm's coarse heap counter (`performance.memory` in Chrome,
// `process.memoryUsage().heapUsed` in Node). Chrome bucketises that counter, so the mean
// over many ticks is the usable number; a single tick's delta is not. The report carries
// its own `source` and `quantised` flags rather than implying precision it does not have.
// A worker realm with neither counter (no `performance.memory`) reports `allocation: null`;
// allocation evidence is therefore Node/harness-side, not a claim about the worker heap.

export const SIM_STEP_PROFILE_SCHEMA = 'spaceface.simStepProfile.v1';

const RING_TICKS = 256;

// `core.preStep`, `core.lifetimeSweep` and `core.publishInputCommand` are top-level step work,
// not sub-phases of another system. The dot is just a namespace, so keep them in the ranking
// denominator; the other dotted ids (`physics.worldStep`, `economy.drift`) remain nested.
function isNestedPhaseId(id) {
  return id.includes('.') && !id.startsWith('core.');
}

function nowNs() {
  if (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') {
    // now() is sub-millisecond float; 1e6 scaling keeps integer ns without losing the fraction.
    return performance.now() * 1e6;
  }
  return Date.now() * 1e6;
}

function heapBytes() {
  const perf = typeof performance !== 'undefined' ? performance : null;
  const mem = perf && perf.memory;
  if (mem && Number.isFinite(mem.usedJSHeapSize) && mem.usedJSHeapSize > 0) {
    return { bytes: mem.usedJSHeapSize, source: 'performance.memory', quantised: true };
  }
  const proc = typeof process !== 'undefined' ? process : null;
  if (proc && typeof proc.memoryUsage === 'function') {
    try {
      const used = proc.memoryUsage().heapUsed;
      if (Number.isFinite(used) && used > 0) {
        return { bytes: used, source: 'process.memoryUsage.heapUsed', quantised: false };
      }
    } catch (_) { /* no heap access in this realm */ }
  }
  return null;
}

function createRing() {
  return { values: new Float64Array(RING_TICKS), head: 0, count: 0 };
}

function pushRing(ring, value) {
  ring.values[ring.head] = value;
  ring.head = (ring.head + 1) % RING_TICKS;
  if (ring.count < RING_TICKS) ring.count++;
}

/** Percentile over the retained ring. `q` in [0,1]. Copies before sorting. */
function ringPercentile(ring, q) {
  const n = ring.count;
  if (n === 0) return 0;
  const scratch = new Float64Array(n);
  const start = (ring.head - n + RING_TICKS) % RING_TICKS;
  for (let i = 0; i < n; i++) scratch[i] = ring.values[(start + i) % RING_TICKS];
  scratch.sort();
  const idx = Math.min(n - 1, Math.max(0, Math.ceil(q * n) - 1));
  return scratch[idx];
}

function ringMean(ring) {
  const n = ring.count;
  if (n === 0) return 0;
  let sum = 0;
  const start = (ring.head - n + RING_TICKS) % RING_TICKS;
  for (let i = 0; i < n; i++) sum += ring.values[(start + i) % RING_TICKS];
  return sum / n;
}

function round(value, digits = 3) {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

/**
 * One profiler per realm. Multi-runtime hosts (the lab) may create their own instance and
 * step it explicitly; the realm singleton is what the production lanes use.
 */
export function createSimStepProfiler(options = {}) {
  const ringTicks = Number.isSafeInteger(options.ringTicks) && options.ringTicks > 0
    ? options.ringTicks
    : RING_TICKS;
  const sampleEveryDefault = Number.isSafeInteger(options.sampleEvery) && options.sampleEvery > 0
    ? options.sampleEvery
    : 1;

  let enabled = options.enabled === true;
  let sampleEvery = sampleEveryDefault;
  let strideCounter = 0;
  let measuringThisTick = false;
  let ticksMeasured = 0;
  let skippedTicks = 0;

  // Retained per-id record. `ring` holds this system's per-tick ms.
  const records = new Map();
  let order = [];            // ids executed in the most recent measured tick
  let tickCalls = 0;
  let tickStartNs = 0;
  let heapAtStart = null;
  let tickHeapDelta = 0;
  let tickHeapSource = null;

  const stepRing = createRing();
  const allocRing = createRing();
  let lastTickMs = 0;
  let lastAllocBytes = 0;
  // The simulation tick the most recent measured step ran, handed in by endTick(tick). Kept
  // apart from `ticksMeasured`: the count is the profiler's own history, this is the game's clock.
  let lastSimTick = null;

  const counters = {
    enabled: 0,
    tickBegin: 0,
    samplesTaken: 0,
  };

  // GC observation. Node (bench harnesses, the lab) exposes exact pause durations through
  // perf_hooks; browsers expose none, so there a significant heap drop between two measured
  // ticks is counted as one collection event (a count, never a duration) and labelled so.
  const gc = {
    source: 'none',
    events: 0,
    pauseMs: 0,
    drops: 0,
    observer: null,
    observed: false,
    windowStartMs: 0,
    windowEndMs: 0,
  };
  function armGcObserver() {
    if (gc.observed) return;
    gc.observed = true;
    try {
      // PerformanceObserver is a realm global in Node 16+ and in browsers; only Node exposes
      // the 'gc' entry type, so one code path serves both: where observing throws, the realm
      // has no GC timing and the heap-drop proxy is what the report carries.
      if (typeof PerformanceObserver === 'function') {
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            gc.events += 1;
            gc.pauseMs += entry.duration || 0;
          }
        });
        observer.observe({ entryTypes: ['gc'] });
        gc.observer = observer;
        gc.source = 'perf_hooks';
        return;
      }
    } catch (_) { /* no GC timing in this realm: fall through to the heap-drop proxy */ }
    gc.source = 'heap-drop';
  }

  function recordFor(id) {
    let rec = records.get(id);
    if (!rec) {
      rec = { id, ring: createRing(), totalMs: 0, calls: 0, lastMs: 0, maxMs: 0 };
      records.set(id, rec);
    }
    return rec;
  }

  return {
    schema: SIM_STEP_PROFILE_SCHEMA,
    get enabled() { return enabled; },
    /** Cheap branch the step loops read once per tick. False means pay nothing. */
    get active() { return enabled; },
    get ticksMeasured() { return ticksMeasured; },
    get sampleEvery() { return sampleEvery; },

    setEnabled(on) {
      const next = !!on;
      if (next === enabled) return enabled;
      enabled = next;
      strideCounter = 0;
      if (next) counters.enabled++;
      return enabled;
    },

    setSampleEvery(n) {
      sampleEvery = Number.isSafeInteger(n) && n > 0 ? n : 1;
      strideCounter = 0;
      return sampleEvery;
    },

    reset() {
      records.clear();
      order = [];
      ticksMeasured = 0;
      skippedTicks = 0;
      strideCounter = 0;
      stepRing.head = 0; stepRing.count = 0;
      allocRing.head = 0; allocRing.count = 0;
      tickCalls = 0;
      lastTickMs = 0;
      lastAllocBytes = 0;
      lastSimTick = null;
      counters.tickBegin = 0;
      counters.samplesTaken = 0;
      gc.events = 0;
      gc.pauseMs = 0;
      gc.drops = 0;
      gc.windowStartMs = 0;
      gc.windowEndMs = 0;
      return this;
    },

    /** True when this tick is one of the sampled ticks. */
    beginTick() {
      if (!enabled) { measuringThisTick = false; return false; }
      const measure = sampleEvery <= 1 || (strideCounter++ % sampleEvery) === 0;
      measuringThisTick = measure;
      if (!measure) { skippedTicks++; return false; }
      counters.tickBegin++;
      // Sample the heap before touching the retained scratch so the delta measures the step,
      // not this bookkeeping. `order` is reused (length reset, never reallocated).
      tickStartNs = nowNs();
      heapAtStart = heapBytes();
      tickHeapDelta = 0;
      tickHeapSource = heapAtStart ? heapAtStart.source : null;
      order.length = 0;
      tickCalls = 0;
      if (!gc.observed) armGcObserver();
      if (!gc.windowStartMs) gc.windowStartMs = tickStartNs / 1e6;
      return true;
    },

    /**
     * Record work that runs between ticks (the lane reply builder). Not part of a measured tick, so
     * it lands straight in the row's ring; the per-tick mean amortises it over measured steps.
     */
    recordOutsideTick(id, ns) {
      if (!enabled) return;
      const rec = recordFor(id);
      rec.lastMs = ns / 1e6;
      if (rec.lastMs > rec.maxMs) rec.maxMs = rec.lastMs;
      rec.calls++;
      rec.totalMs += rec.lastMs;
      pushRing(rec.ring, rec.lastMs);
    },

    /** Record one system's exclusive wall time for this tick. */
    record(id, ns) {
      if (!measuringThisTick) return;
      const rec = recordFor(id);
      rec.lastMs = ns / 1e6;
      if (rec.lastMs > rec.maxMs) rec.maxMs = rec.lastMs;
      rec.calls++;
      rec.totalMs += rec.lastMs;
      tickCalls++;
      order.push(rec);
    },

    /**
     * Close the measured tick. `tick` is the simulation tick the step ran, so the last-tick report
     * names the same step as its buckets; a measured tick handed no tick reports null rather than
     * a stale earlier tick. Skipped (sampled-out) ticks return before touching either value.
     */
    endTick(tick) {
      if (!measuringThisTick) return;
      measuringThisTick = false;
      lastSimTick = Number.isSafeInteger(tick) ? tick : null;
      const elapsedMs = (nowNs() - tickStartNs) / 1e6;
      lastTickMs = elapsedMs;
      pushRing(stepRing, elapsedMs);
      const end = heapBytes();
      if (heapAtStart && end && end.source === heapAtStart.source) {
        tickHeapDelta = end.bytes - heapAtStart.bytes;
        // A collection inside the window makes the delta negative; negative allocation is a
        // GC artifact, not a measurement. Clamp to zero and let the mean absorb it.
        if (tickHeapDelta < 0) {
          // A negative delta is a collection inside the window. Under the heap-drop proxy
          // (no perf_hooks in this realm) a drop past 256 KiB counts as one GC event.
          if (gc.source === 'heap-drop' && tickHeapDelta < -256 * 1024) gc.drops += 1;
          tickHeapDelta = 0;
        }
        lastAllocBytes = tickHeapDelta;
        pushRing(allocRing, tickHeapDelta);
      }
      for (let i = 0; i < order.length; i++) pushRing(order[i].ring, order[i].lastMs);
      ticksMeasured++;
      counters.samplesTaken += tickCalls;
      gc.windowEndMs = (nowNs()) / 1e6;
    },

    /** Rolling report. Sorted by total measured time, descending - the ranking the campaign uses. */
    snapshot() {
      const systems = [];
      let totalMeasuredMs = 0;
      let topLevelMeasuredMs = 0;
      for (const rec of records.values()) {
        const meanMs = ringMean(rec.ring);
        totalMeasuredMs += rec.totalMs;
        // Sub-phases (`physics.worldStep`, `economy.pressure`) are portions of a parent row, not
        // peers of it. Counting them in the denominator made one system read as 47% of the step
        // and invited an agent to optimise the same work three times (E2 review F7). Core step
        // rows are top-level work despite their dotted namespace.
        if (!isNestedPhaseId(rec.id)) topLevelMeasuredMs += rec.totalMs;
        systems.push({
          id: rec.id,
          nested: isNestedPhaseId(rec.id),
          calls: rec.calls,
          // `meanMs`/percentiles are per CALL (a 2 Hz calendar owner contributes only the ticks
          // it actually ran); `meanMsPerTick` amortises its total over the measured ticks so a
          // calendar row can be compared with a table row. Both are labelled, not inferred.
          basis: 'per-call',
          meanMs: round(meanMs),
          meanMsPerTick: round(ticksMeasured > 0 ? rec.totalMs / ticksMeasured : 0),
          p50: round(ringPercentile(rec.ring, 0.5)),
          p95: round(ringPercentile(rec.ring, 0.95)),
          p99: round(ringPercentile(rec.ring, 0.99)),
          max: round(rec.maxMs),
          totalMs: round(rec.totalMs),
        });
      }
      systems.sort((a, b) => b.totalMs - a.totalMs || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      for (const row of systems) {
        // A parent's share is over top-level work only; a sub-phase has no standalone share.
        row.share = !row.nested && topLevelMeasuredMs > 0
          ? round(row.totalMs / topLevelMeasuredMs, 4) : 0;
      }
      const allocMean = ringMean(allocRing);
      return {
        schema: SIM_STEP_PROFILE_SCHEMA,
        enabled,
        sampleEvery,
        ticksMeasured,
        skippedTicks,
        systemsMeasured: systems.length,
        totalMeasuredMs: round(totalMeasuredMs),
        topLevelMeasuredMs: round(topLevelMeasuredMs),
        step: {
          count: stepRing.count,
          basis: 'per-tick',
          meanMs: round(ringMean(stepRing)),
          p50: round(ringPercentile(stepRing, 0.5)),
          p95: round(ringPercentile(stepRing, 0.95)),
          p99: round(ringPercentile(stepRing, 0.99)),
          max: round(stepRing.count ? Math.max(...sampleRing(stepRing)) : 0),
          lastMs: round(lastTickMs),
        },
        allocation: allocRing.count
          ? {
            source: tickHeapSource || 'unavailable',
            bytesPerTickMean: Math.round(allocMean),
            bytesPerTickMax: Math.round(Math.max(...sampleRing(allocRing))),
            samples: allocRing.count,
          }
          : null,
        gc: (() => {
          const windowMs = Math.max(0, gc.windowEndMs - gc.windowStartMs);
          const minutes = windowMs / 60000;
          const events = gc.source === 'perf_hooks' ? gc.events : gc.drops;
          return {
            // perf_hooks: exact pause durations in Node. heap-drop: event count only — a
            // browser exposes no GC timing, so pauseMs stays 0 there rather than guessing.
            source: gc.source,
            events,
            pausesPerMinute: minutes > 0 ? round(events / minutes, 2) : 0,
            pauseMsTotal: round(gc.pauseMs),
            pauseMsPerMinute: minutes > 0 ? round(gc.pauseMs / minutes, 2) : 0,
            windowMs: Math.round(windowMs),
          };
        })(),
        systems,
      };
    },

    /**
     * Last measured tick only — for a live overlay reading one tick. `tick` is how many ticks this
     * profiler has measured (its existing contract); `simTick` is the simulation tick that measured
     * step ran (`null` before the first measured tick or when endTick was handed no tick).
     */
    lastTick() {
      const rows = order.map((rec) => ({ id: rec.id, ms: round(rec.lastMs, 4) }));
      return { tick: ticksMeasured, simTick: lastSimTick, ms: round(lastTickMs), systems: rows, allocBytes: lastAllocBytes };
    },
  };
}

function sampleRing(ring) {
  const n = ring.count;
  if (n === 0) return [0];
  const out = new Array(n);
  const start = (ring.head - n + RING_TICKS) % RING_TICKS;
  for (let i = 0; i < n; i++) out[i] = ring.values[(start + i) % RING_TICKS];
  return out;
}

/** Realm singleton for the worker lane, the main lane and Node harnesses. */
const realmProfiler = createSimStepProfiler();

export function getSimStepProfiler() {
  return realmProfiler;
}

export function setSimStepProfilerEnabled(on) {
  return realmProfiler.setEnabled(on);
}

export function isSimStepProfilerEnabled() {
  return realmProfiler.active;
}

/** `nowNs`/`round` re-exported so step hosts use the same clock as the profiler. */
export { nowNs };
