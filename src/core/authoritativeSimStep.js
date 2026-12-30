// One authored sequence for worker, in-process and focused simulation hosts.
import { runHiddenKeepalive, shouldSkipFullTickSystems } from './presentationFreeze.js';
import { resolveActiveSimMode, SIM_MODE, updateQueueForThisStep } from './catchupPolicy.js';
import { getSimStepProfiler, nowNs } from './simStepProfiler.js';
import { bindSystemIdleProbe, isOptionalSystemId } from '../runtime/authoritativeSystemManifest.js';
import { dedupError } from './warnDedup.js';

function stepEntry(system, clock) {
  return { system, clock, active: true, idle: bindSystemIdleProbe(system), update: null, name: system.name,
    optional: isOptionalSystemId(system.name) };
}

// Only installed on the sim's private prototype forks. Keep one live method
// slot across every mode and phase, including init and late diagnostic wraps.
// Focused hosts can pass their own unmodified system arrays to the stepper.
export function compileSimUpdate(system, clock) {
  const row = stepEntry(system, clock);
  // Only event-driven, full-rate owners opt in. A wake changes every
  // prebuilt queue at once, including a later slot in the current step.
  if (system.updateActive === false && !clock && !Object.hasOwn(system, 'updateActive')) {
    row.active = false;
    Object.defineProperty(system, 'updateActive', {
      get() { return row.active; },
      set(active) { row.active = active; },
    });
  }
  const method = Object.getOwnPropertyDescriptor(system.definition, 'update');
  if (typeof method?.value === 'function' && !Object.hasOwn(system, 'update')) {
    row.update = method.value;
    Object.defineProperty(system, 'update', {
      configurable: true,
      get() { return row.update; },
      set(fn) { row.update = fn; },
    });
  }
  return row;
}

export function createAuthoritativeStepper({
  state,
  input = null,
  core,
  postInputPartitions,
  getSystem,
  bus,
  mode = 'worker',
  getPerf = null,
  perfNow = null,
}) {
  const worker = mode === 'worker';
  const headless = mode === 'headless';
  const profiler = getSimStepProfiler();
  const keepaliveRequest = { state, input, getSystem, dt: 0, wallDt: 0, onInvoke: null };
  const systemNames = postInputPartitions?.all.map(system => system.name) || [];
  const rawEntries = postInputPartitions?.compiled ? null : new Map();
  if (rawEntries) {
    for (const system of postInputPartitions?.all || []) {
      rawEntries.set(system, stepEntry(system, postInputPartitions.clockFor?.(system)));
    }
  }
  const hasDispatchMode = typeof bus?.setDispatchMode === 'function';

  // One scratch record per stepper. The top-level spans never overlap.
  // A nameless begin times work without counting a system invocation.
  const recorder = {
    tier1: null,
    perf: null,
    profile: false,
    now: null,
    start: 0,
    count(name) {
      recorder.tier1?.countSystemInvocation(name);
    },
    begin(name) {
      if (name) this.count(name);
      if (this.now) this.start = this.now();
    },
    end(name) {
      if (!this.now) return;
      const elapsed = this.now() - this.start;
      this.perf?.recordSystem(name, elapsed);
      if (this.profile) profiler.record(name, this.perf ? elapsed * 1e6 : elapsed);
    },
  };

  function keepalive(dt = 0, wallDt = dt) {
    keepaliveRequest.dt = dt;
    keepaliveRequest.wallDt = wallDt;
    runHiddenKeepalive(keepaliveRequest);
  }

  function publishBoundary(tickBoundary) {
    if (typeof tickBoundary?.publishInputCommand === 'function') {
      const stamp = typeof input?.inputActivityStamp === 'function' ? input.inputActivityStamp() : null;
      tickBoundary.publishInputCommand(state.input, state.tick, stamp);
    }
  }

  // Admission and the method slot are live until this owner's turn.
  function runRow(row, turn, dt, rec) {
    const { system, idle } = row;
    if (idle && !idle(state)) return;
    rec?.count(row.name);
    const update = row.update ?? system.update;
    if (idle) update.call(system, turn?.dt ?? dt, state, turn?.work, true);
    else update.call(system, turn?.dt ?? dt, state, turn?.work);
  }

  // An optional owner drops what it was holding and is asked again on its next
  // turn, as the bus does with a listener.
  function runOptionalRow(row, turn, dt, rec) {
    try { runRow(row, turn, dt, rec); } catch (error) {
      dedupError('system ' + row.name, `[SpaceFace] ${row.name} failed`, error);
      try { row.system.afterFault?.(); } catch { /* the fault above is the one worth reading */ }
    }
  }

  // One exception boundary for the whole queue. A throwing probe or update
  // must still close its own timing span, including a skipped idle turn.
  function runQueue(queue, dt, rec) {
    let measured = null;
    try {
      for (let i = 0; i < queue.length; i++) {
        const row = rawEntries ? rawEntries.get(queue[i]) : queue[i];
        if (!row.active) continue;
        const turn = row.clock && postInputPartitions.prepareUpdate(row.system, dt, state, row.clock);
        if (rec) { rec.begin(); measured = row; }
        if (row.optional) runOptionalRow(row, turn, dt, rec);
        else runRow(row, turn, dt, rec);
        if (rec) { measured = null; rec.end(row.name); }
      }
    } finally {
      if (measured) rec.end(measured.name);
    }
  }

  function step(dt, tickBoundary = null) {
    const perf = getPerf?.(state);
    const start = perf ? perfNow() : 0;
    const tier1 = worker ? null : (perf || state.perfRuntime)?.tier1;
    const counter = tier1?.isEnabled() ? tier1 : null;
    const frozen = shouldSkipFullTickSystems(state);

    // Worker presentation already flows through its journal. Preserve its spawn
    // batch independently of the registry's per-player presentation deferral.
    const deferred = !worker && (!frozen || headless);
    const prevDispatchMode = hasDispatchMode ? bus.getDispatchMode() : null;
    if (worker) bus?.beginSpawnedBatchWindow?.();
    if (deferred) bus?.beginStep?.(state.playerId);
    try {
      if (frozen) {
        if (headless && counter) {
          recorder.tier1 = counter;
          keepaliveRequest.onInvoke = recorder.count;
        }
        try {
          keepalive(dt);
        } finally {
          keepaliveRequest.onInvoke = null;
          // Live runners reserve an input command even on a frozen tick.
          // Focused/headless ticks historically leave the tick counter unchanged.
          if (!headless) {
            state.tick += 1;
            publishBoundary(tickBoundary);
          }
        }
        return 'keepalive';
      }

      if (hasDispatchMode) {
        const activeMode = resolveActiveSimMode(state);
        bus.setDispatchMode(
          activeMode === SIM_MODE.UNSCOPED || activeMode === SIM_MODE.UNKNOWN ? null : activeMode,
        );
      }

      const profile = profiler.active;
      const measure = perf?.shouldMeasureSystemsThisStep(state.tick) || profile;
      let rec = null;
      if (measure || counter) {
        rec = recorder;
        rec.tier1 = counter;
        rec.perf = perf;
        rec.profile = profile;
        rec.now = measure ? (perf ? perfNow : nowNs) : null;
      }
      if (profile) profiler.beginTick();

      if (core?.preStep) {
        rec?.begin('core.preStep');
        try { core.preStep(dt, state); }
        finally { rec?.end('core.preStep'); }
      }
      if (input?.update) {
        rec?.begin(input.name || 'input');
        try {
          tickBoundary?.beforeInputSample?.();
          input.update(dt, state);
        }
        finally { rec?.end(input.name || 'input'); }
      }
      const boundaryRecorder = worker && profile ? rec : null;
      boundaryRecorder?.begin();
      publishBoundary(tickBoundary);
      boundaryRecorder?.end('core.publishInputCommand');

      rec?.begin();
      try { postInputPartitions.drainStep(dt, state); }
      finally { rec?.end('core.tickDrains'); }

      runQueue(updateQueueForThisStep(postInputPartitions, state), dt, rec);

      if (deferred) bus?.drainStepDeferred?.();
      if (core?.lifetimeSweep) {
        rec?.begin('core.lifetimeSweep');
        try { core.lifetimeSweep(dt, state); }
        finally { rec?.end('core.lifetimeSweep'); }
      }
      if (profile) profiler.endTick(state.tick);
      return 'gameplay';
    } finally {
      if (hasDispatchMode) bus.setDispatchMode(prevDispatchMode);
      if (perf) perf.recordStepTotal(perfNow() - start);
      if (deferred) bus?.endStep?.();
      if (worker) bus?.endSpawnedBatchWindow?.();
    }
  }

  return {
    keepalive,
    step,
    debugSystemNames: () => systemNames.slice(),
  };
}
