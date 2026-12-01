// Node-only measurements. These observers never enter the saved game state.
import { getHeapStatistics } from 'node:v8';
import { performance, PerformanceObserver } from 'node:perf_hooks';

export function quantile(values, fraction) {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const at = (sorted.length - 1) * fraction;
  const lo = Math.floor(at);
  return sorted[lo] + (sorted[Math.ceil(at)] - sorted[lo]) * (at - lo);
}

export function distribution(values) {
  return { count: values.length, mean: values.reduce((sum, value) => sum + value, 0) / (values.length || 1),
    median: quantile(values, 0.5), q1: quantile(values, 0.25), q3: quantile(values, 0.75),
    iqr: quantile(values, 0.75) - quantile(values, 0.25), p99: quantile(values, 0.99),
    max: values.length ? Math.max(...values) : 0 };
}

export function windowsOverlap(start, end, gcStart, gcEnd) {
  return start <= gcEnd && gcStart <= end;
}

export function auditGcWindows(starts, ends, events, length = starts.length) {
  const crossed = [];
  const ordered = events.slice().sort((a, b) => a.startTime - b.startTime);
  const latestEnd = new Float64Array(ordered.length);
  for (let i = 0; i < ordered.length; i++) latestEnd[i] = Math.max(i ? latestEnd[i - 1] : -Infinity,
    ordered[i].startTime + ordered[i].duration);
  for (let i = 0; i < length; i++) {
    let lo = 0; let hi = ordered.length;
    while (lo < hi) {
      const middle = (lo + hi) >>> 1;
      if (ordered[middle].startTime <= ends[i]) lo = middle + 1;
      else hi = middle;
    }
    if (lo && latestEnd[lo - 1] >= starts[i]) crossed.push(i);
  }
  return crossed;
}

export function createSystemHotpathProfile({ mode = 'cpu', capacity = 8192, forceGc = mode === 'allocation' } = {}) {
  if (!['cpu', 'allocation'].includes(mode)) throw new Error(`Unknown hotpath profile mode: ${mode}`);
  if (forceGc && typeof global.gc !== 'function') throw new Error('Allocation profile requires --expose-gc');
  const allocation = mode === 'allocation';
  const owners = new Map();
  const ids = [];
  const elapsedNs = new Float64Array(capacity);
  const userUs = new Float64Array(capacity);
  const systemUs = new Float64Array(capacity);
  const heapBytes = new Float64Array(capacity);
  const externalBytes = new Float64Array(capacity);
  const starts = new Float64Array(capacity);
  const ends = new Float64Array(capacity);
  const tickNumbers = new Float64Array(capacity);
  const gcEvents = [];
  const calibration = [];
  const stack = Array.from({ length: 16 }, () => ({ owner: null, ns: 0n, heap: 0, external: 0, start: 0, call: 0 }));
  let callStarts = new Float64Array(0);
  let callEnds = new Float64Array(0);
  let callTicks = new Uint32Array(0);
  let callOwners = new Uint32Array(0);
  let callHeapBytes = new Float64Array(0);
  let count = 0; let depth = 0; let callCount = 0;
  let startNs = 0n; let startCpu = null; let startHeap = 0; let startExternal = 0;
  let measuring = false; let emptyBracketBytes = 0;
  const observer = new PerformanceObserver(list => {
    for (const entry of list.getEntries()) gcEvents.push({ startTime: entry.startTime, duration: entry.duration,
      kind: entry.detail?.kind ?? null, flags: entry.detail?.flags ?? null });
  });
  observer.observe({ entryTypes: ['gc'] });

  function register(names) {
    if (measuring) throw new Error('Owners must be registered before measurement');
    for (const id of names) {
      if (!id || owners.has(id)) continue;
      const index = ids.length;
      ids.push(id);
      owners.set(id, { id, index, calls: new Uint32Array(capacity), ns: new Float64Array(capacity),
        heap: new Float64Array(capacity), external: new Float64Array(capacity) });
    }
    if (!count) reset();
  }

  function reset() {
    measuring = false; count = 0; depth = 0; callCount = 0; gcEvents.length = 0;
    for (const values of [elapsedNs, userUs, systemUs, heapBytes, externalBytes, starts, ends, tickNumbers]) values.fill(0);
    for (const owner of owners.values()) for (const values of [owner.calls, owner.ns, owner.heap, owner.external]) values.fill(0);
    // At most two calls per registered owner per tick. Current core has two phases.
    const callsCapacity = capacity * Math.max(32, owners.size * 2);
    if (allocation && callStarts.length < callsCapacity) {
      callStarts = new Float64Array(callsCapacity); callEnds = new Float64Array(callsCapacity);
      callTicks = new Uint32Array(callsCapacity); callOwners = new Uint32Array(callsCapacity);
      callHeapBytes = new Float64Array(callsCapacity);
    }
    if (forceGc) global.gc();
    calibration.length = 0;
    if (allocation) {
      // Warm the exact two getter/two clock bracket before retaining its noise floor.
      for (let i = 0; i < 256; i++) {
        const before = getHeapStatistics().used_heap_size;
        const a = process.hrtime.bigint();
        const b = process.hrtime.bigint();
        const after = getHeapStatistics().used_heap_size;
        if (i >= 128) calibration.push(after - before);
        void a; void b;
      }
      emptyBracketBytes = quantile(calibration, 0.5);
    }
  }

  function beginTick(state) {
    if (count >= capacity) throw new RangeError('Hotpath sample capacity exhausted');
    // GC is a measurement boundary, never charged to the measured game interval.
    if (forceGc) {
      if (count % 64 === 0) global.gc();
      else global.gc({ type: 'minor', execution: 'sync' });
    }
    if (allocation) {
      const heap = getHeapStatistics(); startHeap = heap.used_heap_size; startExternal = heap.external_memory;
    }
    tickNumbers[count] = (state.tick || 0) + 1;
    starts[count] = performance.now();
    startCpu = process.cpuUsage();
    startNs = process.hrtime.bigint();
    measuring = true;
  }

  function beginInvocation(id) {
    if (!measuring) return;
    const owner = owners.get(id);
    if (!owner) throw new Error(`Unregistered measured owner: ${id}`);
    if (depth >= stack.length) throw new RangeError('Hotpath invocation nesting exhausted');
    const frame = stack[depth++];
    frame.owner = owner;
    owner.calls[count]++;
    if (allocation) {
      if (callCount >= callStarts.length) throw new RangeError('Hotpath invocation capacity exhausted');
      frame.call = callCount++;
      callTicks[frame.call] = count; callOwners[frame.call] = owner.index;
      callStarts[frame.call] = performance.now();
      const heap = getHeapStatistics(); frame.heap = heap.used_heap_size; frame.external = heap.external_memory;
    }
    frame.ns = process.hrtime.bigint();
  }

  function endInvocation() {
    if (!measuring || !depth) return;
    const endNs = process.hrtime.bigint();
    const frame = stack[--depth];
    if (allocation) {
      const heap = getHeapStatistics();
      const delta = heap.used_heap_size - frame.heap;
      frame.owner.heap[count] += delta;
      frame.owner.external[count] += heap.external_memory - frame.external;
      callHeapBytes[frame.call] = delta;
      callEnds[frame.call] = performance.now();
    }
    frame.owner.ns[count] += Number(endNs - frame.ns);
  }

  function endTick() {
    if (!measuring) return;
    while (depth) endInvocation();
    const endNs = process.hrtime.bigint();
    const cpu = process.cpuUsage(startCpu);
    elapsedNs[count] = Number(endNs - startNs);
    userUs[count] = cpu.user; systemUs[count] = cpu.system;
    if (allocation) {
      const heap = getHeapStatistics();
      heapBytes[count] = heap.used_heap_size - startHeap;
      externalBytes[count] = heap.external_memory - startExternal;
    }
    ends[count] = performance.now();
    count++; measuring = false;
  }

  async function flush() {
    // V8 delivers GC entries asynchronously; the fight bench exits explicitly.
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
    for (const entry of observer.takeRecords()) gcEvents.push({ startTime: entry.startTime, duration: entry.duration,
      kind: entry.detail?.kind ?? null, flags: entry.detail?.flags ?? null });
  }

  function snapshot({ includeTicks = true } = {}) {
    const gcTicks = auditGcWindows(starts, ends, gcEvents, count);
    const gcCalls = allocation ? auditGcWindows(callStarts, callEnds, gcEvents, callCount) : [];
    const negativeTicks = [];
    const negativeCalls = [];
    for (let i = 0; i < count; i++) if (heapBytes[i] < 0) negativeTicks.push(i + 1);
    for (let i = 0; i < callCount; i++) if (callHeapBytes[i] < 0) negativeCalls.push(i);
    const perTickOwnerHeap = new Float64Array(count);
    const systemRows = [];
    for (const owner of owners.values()) {
      let calls = 0; let ns = 0; let rawHeap = 0; let external = 0;
      for (let i = 0; i < count; i++) {
        calls += owner.calls[i]; ns += owner.ns[i]; rawHeap += owner.heap[i]; external += owner.external[i];
        perTickOwnerHeap[i] += owner.heap[i];
      }
      systemRows.push({ id: owner.id, invocations: calls, elapsedNs: ns,
        elapsedMsPerTick: ns / 1e6 / (count || 1), rawHeapBytes: rawHeap,
        adjustedOwnerHeapBytes: rawHeap - calls * emptyBracketBytes, externalBytes: external,
        ...(includeTicks && calls ? { samples: { invocations: Array.from(owner.calls.subarray(0, count)),
          elapsedNs: Array.from(owner.ns.subarray(0, count)), rawHeapBytes: Array.from(owner.heap.subarray(0, count)),
          externalBytes: Array.from(owner.external.subarray(0, count)) } } : {}) });
    }
    const tickMs = Array.from(elapsedNs.subarray(0, count), value => value / 1e6);
    const cpuMs = Array.from(userUs.subarray(0, count), (value, i) => (value + systemUs[i]) / 1000);
    const rawHeap = Array.from(heapBytes.subarray(0, count));
    const residue = rawHeap.map((value, i) => value - perTickOwnerHeap[i]);
    return { schema: 'spaceface.systemHotpathProfile.v1', mode, ticksMeasured: count,
      clock: 'process.hrtime.bigint elapsed nanoseconds; process.cpuUsage user+system microseconds per complete step',
      allocationMethod: 'signed v8.getHeapStatistics used_heap_size deltas; forced full GC at reset and every 64 tick boundaries, forced minor GC at other allocation tick boundaries; single-threaded V8, allocation-buffer parking disabled; no collection probes',
      externalMethod: 'signed external_memory change; net external retention, not an allocation counter; Wasm/native allocation totals unavailable',
      flags: process.execArgv.slice(), capacity, emptyBracketBytes, calibration: distribution(calibration),
      elapsedMsPerTick: distribution(tickMs), processCpuMsPerTick: distribution(cpuMs),
      rawHeapBytesPerTick: allocation ? distribution(rawHeap) : null,
      steadyRawHeapBytesPerTick: allocation ? distribution(rawHeap.slice(599, 3600)) : null,
      rawUnattributedHeapBytesPerTick: allocation ? distribution(residue) : null,
      validAllocationWindow: !allocation || (!gcTicks.length && !gcCalls.length && !negativeTicks.length && !negativeCalls.length),
      gcCrossedTickOrdinals: gcTicks.map(i => i + 1), gcCrossedInvocations: gcCalls,
      negativeHeapTickOrdinals: negativeTicks, negativeHeapInvocations: negativeCalls,
      gcEvents, systems: systemRows,
      ...(includeTicks ? { samples: { tick: Array.from(tickNumbers.subarray(0, count)), elapsedNs: Array.from(elapsedNs.subarray(0, count)),
        processUserUs: Array.from(userUs.subarray(0, count)), processSystemUs: Array.from(systemUs.subarray(0, count)),
        rawHeapBytes: rawHeap, rawUnattributedHeapBytes: residue, externalBytes: Array.from(externalBytes.subarray(0, count)),
        startMs: Array.from(starts.subarray(0, count)), endMs: Array.from(ends.subarray(0, count)),
        ...(allocation ? { invocations: { ownerIds: ids.slice(), tick: Array.from(callTicks.subarray(0, callCount)),
          owner: Array.from(callOwners.subarray(0, callCount)), startMs: Array.from(callStarts.subarray(0, callCount)),
          endMs: Array.from(callEnds.subarray(0, callCount)), rawHeapBytes: Array.from(callHeapBytes.subarray(0, callCount)) } } : {}) } } : {}) };
  }

  return { register, reset, beginTick, endTick, beginInvocation, endInvocation, snapshot, flush,
    dispose() { observer.disconnect(); } };
}

// Same opt-in dispatch seam as deterministic counters, without allocating their
// sparse record rows or updating a per-site Map during timing/allocation passes.
export function createHotpathCounterAdapter(observer) {
  let keepalive = false;
  return {
    register(ids) { observer.register(ids); },
    reset() { keepalive = false; observer.reset(); },
    beginTick(state) { keepalive = false; observer.beginTick(state); },
    endTick() { keepalive = false; observer.endTick(); },
    invoke(id, fn, receiver, args) {
      observer.beginInvocation(id);
      try { return fn.apply(receiver, args); }
      finally { observer.endInvocation(); }
    },
    enterKeepalive(id) {
      if (keepalive) observer.endInvocation();
      observer.beginInvocation(id); keepalive = true;
    },
    leaveKeepalive() { if (keepalive) observer.endInvocation(); keepalive = false; },
    visit() {},
    snapshot(options) {
      const hotpath = observer.snapshot(options);
      return { schema: 'spaceface.systemWorkCounters.v1', unit: 'declared-collection-record-visit',
        ticksMeasured: hotpath.ticksMeasured, totalRecords: null,
        recordsMeasured: false, hotpath };
    },
  };
}
