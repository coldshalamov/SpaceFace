// Self-contained Playwright page.evaluate callback. Install a draw observer before this probe
// and remove this probe first so both wrappers can restore their own predecessor.
//
// WebGL2 sync completion is a GL command-stream boundary, not a compositor or display receipt.
// https://registry.khronos.org/webgl/specs/latest/2.0/#5.52
// Unity's queue-depth control motivates the latency/throughput comparison on D3D.
// https://docs.unity3d.com/6000.2/Documentation/ScriptReference/QualitySettings-maxQueuedFrames.html
export function installGpuFrameAdmissionProbe({ maxOutstanding = 1 } = {}) {
  if (maxOutstanding !== 1 && maxOutstanding !== 2) {
    return { installed: false, reason: 'expected-one-or-two-outstanding-frames' };
  }
  const slot = '__SF_GPU_FRAME_ADMISSION__';
  window[slot]?.stop?.();
  const sf = window.SF;
  const registry = sf?.registry;
  const owner = registry?.get?.('render');
  const renderer = owner?.renderer;
  const canvas = renderer?.domElement;
  const draw = owner?.drawPreparedFrame;
  const renderUpdate = registry?.renderUpdate;
  const destroy = owner?.destroy;
  const rejected = reason => ({ installed: false, reason });
  if (!/\bElectron\//i.test(navigator.userAgent)) return rejected('requires-native-electron');
  if (typeof draw !== 'function' || typeof renderUpdate !== 'function'
      || typeof destroy !== 'function' || !canvas?.isConnected) return rejected('renderer-unavailable');

  let gl;
  let device;
  try {
    gl = renderer.getContext();
    if (!(gl instanceof WebGL2RenderingContext) || gl.isContextLost()) {
      return rejected('requires-live-webgl2');
    }
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    device = debugInfo && gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
  } catch {
    return rejected('hardware-context-query-failed');
  }
  if (!/\b(Intel|NVIDIA|AMD|Radeon|Apple|Qualcomm|Adreno|Mali)\b/i.test(device)
      || /swiftshader|software|llvmpipe|softpipe|warp|basic render|virtualbox|vmware/i.test(device)) {
    return rejected('requires-identified-hardware-webgl2');
  }

  const pollBudgetMs = 2;
  const clockStallMs = 250;
  const fenceTimeoutMs = 250;
  const pending = [];
  const stats = {
    eligibleAttempts: 0, skippedDraws: 0, bypassedDraws: 0, worldSubmissions: 0,
    fencesCreated: 0, fencesCompleted: 0, fencesDiscarded: 0, peakOutstanding: 0,
    pollCalls: 0, pollTotalMs: 0, pollMaxMs: 0, fenceMaxMs: 0, deleteMaxMs: 0,
    maxObservedFenceAgeMs: 0, clockAdvancedWhileSkipping: 0, longestClockHoldMs: 0,
  };
  let active = true;
  let reason = null;
  let currentFrame = null;
  let lastFrame = null;
  let lastSequence = null;
  let lastLifecycle = null;
  let lastAdmission = null;
  let lastSectorEntry = null;
  let lastClock = null;
  let lastClockAdvance = null;
  let previousSkipped = false;
  const originalDrawOwn = Object.getOwnPropertyDescriptor(owner, 'drawPreparedFrame');
  const originalUpdateOwn = Object.getOwnPropertyDescriptor(registry, 'renderUpdate');
  const originalDestroyOwn = Object.getOwnPropertyDescriptor(owner, 'destroy');

  function restore(target, name, wrapper, originalOwn) {
    if (target[name] !== wrapper) return;
    if (originalOwn) Object.defineProperty(target, name, originalOwn);
    else delete target[name];
  }

  function deleteFence(sync) {
    const start = performance.now();
    try { gl.deleteSync(sync); }
    finally { stats.deleteMaxMs = Math.max(stats.deleteMaxMs, performance.now() - start); }
  }

  function resetFlight(lost = false) {
    while (pending.length) {
      const { sync } = pending.shift();
      stats.fencesDiscarded++;
      if (!lost) {
        try { deleteFence(sync); }
        catch { reason ||= 'fence-delete-error'; }
      }
    }
    lastFrame = null;
    lastClock = null;
    lastClockAdvance = null;
    previousSkipped = false;
  }

  function read() {
    return {
      installed: true, active, reason, device, maxOutstanding, outstanding: pending.length,
      pollBudgetMs, clockStallMs, fenceTimeoutMs, ...stats,
    };
  }

  function stop(cause = 'stopped', lost = false) {
    if (!active) return read();
    active = false;
    reason = cause;
    restore(owner, 'drawPreparedFrame', wrappedDraw, originalDrawOwn);
    restore(registry, 'renderUpdate', wrappedUpdate, originalUpdateOwn);
    restore(owner, 'destroy', wrappedDestroy, originalDestroyOwn);
    canvas.removeEventListener('webglcontextlost', onLost);
    canvas.removeEventListener('webglcontextrestored', onRestored);
    window.removeEventListener('pagehide', onPageHide);
    resetFlight(lost);
    return read();
  }

  function onLost() { stop('context-lost', true); }
  function onRestored() { stop('context-restored', true); }
  function onPageHide() { stop('page-hidden-for-navigation'); }
  function wrappedDestroy(...args) {
    stop('renderer-destroyed', owner._contextLost === true);
    return destroy.apply(this, args);
  }

  function wrappedUpdate(alpha, frameDt, frame) {
    const outer = currentFrame;
    currentFrame = frame;
    try { return renderUpdate.apply(this, arguments); }
    finally {
      currentFrame = outer;
      if (active && frame && (lastFrame !== frame || lastSequence !== frame.sequence)) {
        resetFlight();
        if (reason || stats.deleteMaxMs >= pollBudgetMs) stop(reason || 'delete-budget-exceeded');
      }
    }
  }

  function poll(now) {
    while (pending.length) {
      const { sync, submittedAt } = pending[0];
      const start = performance.now();
      let result;
      try { result = gl.clientWaitSync(sync, 0, 0); }
      finally {
        const pollMs = performance.now() - start;
        stats.pollCalls++;
        stats.pollTotalMs += pollMs;
        stats.pollMaxMs = Math.max(stats.pollMaxMs, pollMs);
      }
      if (stats.pollMaxMs >= pollBudgetMs) return 'poll-budget-exceeded';
      const age = now - submittedAt;
      stats.maxObservedFenceAgeMs = Math.max(stats.maxObservedFenceAgeMs, age);
      if (result === gl.TIMEOUT_EXPIRED) return age >= fenceTimeoutMs ? 'fence-timeout' : null;
      if (result !== gl.ALREADY_SIGNALED && result !== gl.CONDITION_SATISFIED) return 'fence-wait-failed';
      pending.shift();
      stats.fencesCompleted++;
      deleteFence(sync);
      if (stats.deleteMaxMs >= pollBudgetMs) return 'delete-budget-exceeded';
    }
    return null;
  }

  function wrappedDraw(...args) {
    if (!active) return draw.apply(this, args);
    const state = owner.state;
    const render = state?.render;
    const frame = currentFrame;
    const ui = state?.ui;
    if (this !== owner || window.SF !== sf || owner.renderer !== renderer || !canvas.isConnected) {
      stop('renderer-owner-changed', owner._contextLost === true);
      return draw.apply(this, args);
    }
    const ordinary = frame && owner._presentationFrame === frame && frame.worldSubmitted === false
      && Number.isSafeInteger(frame.sequence) && (frame !== lastFrame || frame.sequence !== lastSequence)
      && frame.lifecycleState === 'foreground-visible' && frame.frameDt > 0
      && document.visibilityState === 'visible' && state.mode === 'flight' && state.timeScale > 0
      && render && Number.isFinite(render.loadSession?.paint?.firstPlayableFrameAt)
      && Number.isFinite(render.loadSession?.picture.firstDrawSubmittedAt)
      && render.loadSession?.veil?.holdsSim !== true && owner.loadSession?.holds.deferMeshStreaming !== true
      && render.loadSession?.holds?.sectorShellAdmission !== true && owner._contextLost !== true
      && owner._contextRecovery?.pending !== true && !owner._orientationResizePending
      && owner._environmentVariantAdmissionPending !== true
      && (!render.continueAdmission?.picture || render.continueAdmission.uncoveredFrame)
      && !ui?.docked && !ui?.screenStack?.length && !ui?.agentFeedbackActive && !ui?.fulfillmentBlackoutActive;
    if (!ordinary) {
      stats.bypassedDraws++;
      if (owner._contextLost === true) stop('context-lost', true);
      else {
        resetFlight();
        if (reason || stats.deleteMaxMs >= pollBudgetMs) stop(reason || 'delete-budget-exceeded');
      }
      return draw.apply(this, args);
    }
    if (!lastFrame || frame.lifecycleGeneration !== lastLifecycle
        || render.admissionRunGeneration !== lastAdmission || state.world?.enterSerial !== lastSectorEntry) {
      resetFlight();
      if (reason || stats.deleteMaxMs >= pollBudgetMs) stop(reason || 'delete-budget-exceeded');
      lastLifecycle = frame.lifecycleGeneration;
      lastAdmission = render.admissionRunGeneration;
      lastSectorEntry = state.world?.enterSerial;
      // A new visible context/sector earns its first picture without queue admission.
      lastFrame = frame;
      lastSequence = frame.sequence;
      stats.bypassedDraws++;
      return draw.apply(this, args);
    }
    lastFrame = frame;
    lastSequence = frame.sequence;
    stats.eligibleAttempts++;
    const now = performance.now();
    const clock = owner._snapshotFence?.newestSnapshot?.()?.simTime ?? state.simTime;
    if (lastClock === null || clock > lastClock) {
      if (previousSkipped) stats.clockAdvancedWhileSkipping++;
      lastClockAdvance = now;
    }
    const clockHold = now - lastClockAdvance;
    stats.longestClockHoldMs = Math.max(stats.longestClockHoldMs, clockHold);
    if (!Number.isFinite(clock) || (lastClock !== null && clock < lastClock)
        || clockHold >= clockStallMs) stop('authority-clock-unsafe');
    else lastClock = clock;

    if (active && pending.length) {
      try {
        const error = poll(now);
        if (error) stop(error);
      } catch { stop('fence-poll-error'); }
    }
    if (active && pending.length >= maxOutstanding) {
      stats.skippedDraws++;
      previousSkipped = true;
      return false;
    }
    previousSkipped = false;
    const before = render.worldSubmittedFrames;
    const result = draw.apply(this, args);
    if (result === true && render.worldSubmittedFrames === before + 1) {
      stats.worldSubmissions++;
      if (active) {
        const start = performance.now();
        try {
          // The native rAF draw owns command delivery. Polling uses zero flags so it
          // never explicitly flushes the command stream from an admission decision.
          const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          const elapsed = performance.now() - start;
          stats.fenceMaxMs = Math.max(stats.fenceMaxMs, elapsed);
          if (sync) {
            pending.push({ sync, submittedAt: start });
            stats.fencesCreated++;
            stats.peakOutstanding = Math.max(stats.peakOutstanding, pending.length);
          }
          if (!sync || elapsed >= pollBudgetMs) stop(sync ? 'fence-budget-exceeded' : 'fence-create-failed');
        } catch { stop('fence-create-error'); }
      }
    }
    return result;
  }

  owner.drawPreparedFrame = wrappedDraw;
  owner.destroy = wrappedDestroy;
  registry.renderUpdate = wrappedUpdate;
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  window.addEventListener('pagehide', onPageHide);
  window[slot] = { read, stop };
  return read();
}
