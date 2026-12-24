// One authored sequence for worker, in-process and focused simulation hosts.
import { runHiddenKeepalive, shouldSkipFullTickSystems } from './presentationFreeze.js';
import { resolveActiveSimMode, SIM_MODE, updateQueueForThisStep } from './catchupPolicy.js';
import { getSimStepProfiler, nowNs } from './simStepProfiler.js';
import { advanceCollisionProxyResolveEpoch } from '../data/collisionProxyManifests.js';
import { bindSystemIdleProbe } from '../runtime/authoritativeSystemManifest.js';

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
  // Owners the manifest lets sleep (SYSTEM_IDLE) and own a probe for.
  // Queue membership is fixed by the scheduler. Bind clocks and idle probes once,
  // but look up update on the live owner so a reinitialised system still takes over.
  // The bound probe makes one admission decision per scheduled turn; that
  // admission travels to update() so the owner never probes its ledger twice.
  const entries = new Map();
  const queues = new WeakMap();
  for (const system of postInputPartitions?.all || []) {
    entries.set(system, {
      system,
      clock: postInputPartitions.clockFor?.(system),
      idle: bindSystemIdleProbe(system),
    });
  }
  function stepQueue() {
    const queue = updateQueueForThisStep(postInputPartitions, state);
    let rows = queues.get(queue);
    if (!rows) {
      rows = queue.map(system => entries.get(system));
      queues.set(queue, rows);
    }
    return rows;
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

  // One exception boundary for the whole queue. A throwing probe or update
  // must still close its own timing span, including a skipped idle turn.
  function runQueue(queue, dt, rec) {
    let measured = null;
    try {
      for (let i = 0; i < queue.length; i++) {
        const { system, clock, idle } = queue[i];
        const turn = clock && postInputPartitions.prepareUpdate(system, dt, state, clock);
        if (rec) { rec.begin(); measured = system; }
        const admitted = idle ? idle(state) : true;
        if (admitted) {
          rec?.count(system.name);
          const stepDt = turn?.dt ?? dt;
          if (idle) system.update(stepDt, state, turn?.work, admitted);
          else system.update(stepDt, state, turn?.work);
        }
        if (rec) { measured = null; rec.end(system.name); }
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

      if (worker) advanceCollisionProxyResolveEpoch();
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

      runQueue(stepQueue(), dt, rec);

      if (deferred) bus?.drainStepDeferred?.();
      if (core?.lifetimeSweep) {
        rec?.begin('core.lifetimeSweep');
        try { core.lifetimeSweep(dt, state); }
        finally { rec?.end('core.lifetimeSweep'); }
      }
      if (profile) profiler.endTick(state.tick);
      // RPCs and materialization between worker steps start with a fresh resolve cache.
      if (worker) advanceCollisionProxyResolveEpoch();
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
