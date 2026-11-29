// One authored sequence for worker, in-process and focused simulation hosts.
import { runHiddenKeepalive, shouldSkipFullTickSystems } from './presentationFreeze.js';
import { updateQueueForThisStep } from './catchupPolicy.js';
import { getSimStepProfiler, nowNs } from './simStepProfiler.js';
import { advanceCollisionProxyResolveEpoch } from '../data/collisionProxyManifests.js';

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

  function step(dt, tickBoundary = null) {
    const perf = getPerf?.(state);
    const start = perf ? perfNow() : 0;
    const tier1 = worker ? null : (perf || state.perfRuntime)?.tier1;
    const countSystems = !!tier1 && tier1.isEnabled();
    const frozen = shouldSkipFullTickSystems(state);

    // Worker presentation already flows through its journal. Preserve its spawn
    // batch independently of the registry's per-player presentation deferral.
    const deferred = !worker && (!frozen || headless);
    if (worker) bus?.beginSpawnedBatchWindow?.();
    if (deferred) bus?.beginStep?.(state.playerId);
    try {
      if (frozen) {
        if (headless && countSystems) {
          keepaliveRequest.onInvoke = name => tier1.countSystemInvocation(name);
        }
        try {
          keepalive(dt);
        } finally {
          keepaliveRequest.onInvoke = null;
          // Live runners reserve an input command even on an owed frozen tick.
          // Focused/headless ticks historically leave the tick counter unchanged.
          if (!headless) {
            state.tick += 1;
            publishBoundary(tickBoundary);
          }
        }
        return 'keepalive';
      }

      if (worker) advanceCollisionProxyResolveEpoch();
      const profile = profiler.active;
      const measure = perf?.shouldMeasureSystemsThisStep(state.tick) || profile;
      const now = perf ? perfNow : nowNs;
      if (profile) profiler.beginTick();

      function record(name, startTime) {
        const elapsed = now() - startTime;
        perf?.recordSystem(name, elapsed);
        if (profile) profiler.record(name, perf ? elapsed * 1e6 : elapsed);
      }

      if (core?.preStep) {
        if (countSystems) tier1.countSystemInvocation('core.preStep');
        const t = measure ? now() : 0;
        try { core.preStep(dt, state); }
        finally { if (measure) record('core.preStep', t); }
      }
      if (input?.update) {
        if (countSystems) tier1.countSystemInvocation(input.name || 'input');
        const t = measure ? now() : 0;
        try {
          tickBoundary?.beforeInputSample?.();
          input.update(dt, state);
        }
        finally { if (measure) record(input.name || 'input', t); }
      }
      const boundaryStart = worker && profile ? now() : 0;
      publishBoundary(tickBoundary);
      if (worker && profile) record('core.publishInputCommand', boundaryStart);

      const drainStart = measure ? now() : 0;
      try { postInputPartitions.drainStep(dt, state); }
      finally { if (measure) record('core.tickDrains', drainStart); }

      const queue = updateQueueForThisStep(postInputPartitions, state);
      const updateDt = postInputPartitions.updateDt;
      for (const system of queue) {
        if (countSystems) tier1.countSystemInvocation(system.name);
        const t = measure ? now() : 0;
        try { system.update(updateDt(system, dt, state), state); }
        finally { if (measure) record(system.name, t); }
      }

      if (deferred) bus?.drainStepDeferred?.();
      if (core?.lifetimeSweep) {
        if (countSystems) tier1.countSystemInvocation('core.lifetimeSweep');
        const t = measure ? now() : 0;
        try { core.lifetimeSweep(dt, state); }
        finally { if (measure) record('core.lifetimeSweep', t); }
      }
      if (profile) profiler.endTick();
      // RPCs and materialization between worker steps start with a fresh resolve cache.
      if (worker) advanceCollisionProxyResolveEpoch();
      return 'gameplay';
    } finally {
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
