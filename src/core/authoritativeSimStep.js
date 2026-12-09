// One authored sequence for worker, in-process and focused simulation hosts.
import { runHiddenKeepalive, shouldSkipFullTickSystems } from './presentationFreeze.js';
import { resolveActiveSimMode, SIM_MODE, updateQueueForThisStep } from './catchupPolicy.js';
import { getSimStepProfiler, nowNs } from './simStepProfiler.js';
import { consumeHitStopTick, wireHeroBeatHitStop } from './timeEffects.js';
import { advanceCollisionProxyResolveEpoch } from '../data/collisionProxyManifests.js';
import { SYSTEM_IDLE } from '../runtime/authoritativeSystemManifest.js';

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
  const idleOwners = new Set();
  for (const system of postInputPartitions?.all || []) {
    const probe = system && SYSTEM_IDLE[system.name];
    if (probe && typeof system[probe] === 'function') idleOwners.add(system);
  }
  const hasDispatchMode = typeof bus?.setDispatchMode === 'function';
  // A hero beat stops the whole world for 3 sim ticks; the stop is owed here and spent below.
  wireHeroBeatHitStop(state, bus);

  function recordTiming(perf, profile, now, name, startTime) {
    const elapsed = now() - startTime;
    perf?.recordSystem(name, elapsed);
    if (profile) profiler.record(name, perf ? elapsed * 1e6 : elapsed);
  }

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
    // A menu freeze owns the step first and never spends an owed hit stop.
    const frozen = shouldSkipFullTickSystems(state) || consumeHitStopTick(state);

    // Worker presentation already flows through its journal. Preserve its spawn
    // batch independently of the registry's per-player presentation deferral.
    const deferred = !worker && (!frozen || headless);
    const prevDispatchMode = hasDispatchMode ? bus.getDispatchMode() : null;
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

      if (hasDispatchMode) {
        const activeMode = resolveActiveSimMode(state);
        bus.setDispatchMode(
          activeMode === SIM_MODE.UNSCOPED || activeMode === SIM_MODE.UNKNOWN ? null : activeMode,
        );
      }

      if (worker) advanceCollisionProxyResolveEpoch();
      const profile = profiler.active;
      const measure = perf?.shouldMeasureSystemsThisStep(state.tick) || profile;
      const now = perf ? perfNow : nowNs;
      if (profile) profiler.beginTick();

      if (!measure && !countSystems) {
        if (core?.preStep) core.preStep(dt, state);
        if (input?.update) {
          tickBoundary?.beforeInputSample?.();
          input.update(dt, state);
        }
        publishBoundary(tickBoundary);
        postInputPartitions.drainStep(dt, state);
        const queue = updateQueueForThisStep(postInputPartitions, state);
        const updateDt = postInputPartitions.updateDt;
        for (let i = 0; i < queue.length; i++) {
          const system = queue[i];
          const systemDt = updateDt(system, dt, state);
          if (idleOwners.size && idleOwners.has(system) && system.hasWork(state) === false) continue;
          system.update(systemDt, state);
        }
        if (deferred) bus?.drainStepDeferred?.();
        if (core?.lifetimeSweep) core.lifetimeSweep(dt, state);
        if (worker) advanceCollisionProxyResolveEpoch();
        return 'gameplay';
      }

      if (core?.preStep) {
        if (countSystems) tier1.countSystemInvocation('core.preStep');
        const t = measure ? now() : 0;
        try { core.preStep(dt, state); }
        finally { if (measure) recordTiming(perf, profile, now, 'core.preStep', t); }
      }
      if (input?.update) {
        if (countSystems) tier1.countSystemInvocation(input.name || 'input');
        const t = measure ? now() : 0;
        try {
          tickBoundary?.beforeInputSample?.();
          input.update(dt, state);
        }
        finally { if (measure) recordTiming(perf, profile, now, input.name || 'input', t); }
      }
      const boundaryStart = worker && profile ? now() : 0;
      publishBoundary(tickBoundary);
      if (worker && profile) recordTiming(perf, profile, now, 'core.publishInputCommand', boundaryStart);

      const drainStart = measure ? now() : 0;
      try { postInputPartitions.drainStep(dt, state); }
      finally { if (measure) recordTiming(perf, profile, now, 'core.tickDrains', drainStart); }

      const queue = updateQueueForThisStep(postInputPartitions, state);
      const updateDt = postInputPartitions.updateDt;
      for (let i = 0; i < queue.length; i++) {
        const system = queue[i];
        const systemDt = updateDt(system, dt, state);
        if (idleOwners.size && idleOwners.has(system)) {
          // The probe is the owner's whole cost on a quiet tick; it is timed under its name.
          const t = measure ? now() : 0;
          const idle = system.hasWork(state) === false;
          if (idle) {
            if (measure) recordTiming(perf, profile, now, system.name, t);
            continue;
          }
          if (countSystems) tier1.countSystemInvocation(system.name);
          try { system.update(systemDt, state); }
          finally { if (measure) recordTiming(perf, profile, now, system.name, t); }
          continue;
        }
        if (countSystems) tier1.countSystemInvocation(system.name);
        const t = measure ? now() : 0;
        try { system.update(systemDt, state); }
        finally { if (measure) recordTiming(perf, profile, now, system.name, t); }
      }

      if (deferred) bus?.drainStepDeferred?.();
      if (core?.lifetimeSweep) {
        if (countSystems) tier1.countSystemInvocation('core.lifetimeSweep');
        const t = measure ? now() : 0;
        try { core.lifetimeSweep(dt, state); }
        finally { if (measure) recordTiming(perf, profile, now, 'core.lifetimeSweep', t); }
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
