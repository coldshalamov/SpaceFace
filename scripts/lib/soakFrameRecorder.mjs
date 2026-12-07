// SOAK-1 frame recorder, installed into the game page with page.evaluate(installSoakFrameRecorder).
// Self-contained on purpose: Playwright ships the function's source into the page, so it may use
// nothing from this module's scope. Node tests pass a fake host.
//
// HITCH-HUNT-2: dropRange() lets the harness measure, then remove, a frame it caused itself (the
// forced HeapProfiler GC before each memory sample is one 150-400 ms frame), so no later window —
// a run-over sample a second after an after-60s sample, say — counts the harness's own stall as
// the game's.
export function installSoakFrameRecorder(host = globalThis, { compareFlight = false, missingAfterMs = 10_000, requiredRuleset = null } = {}) {
  if (host.__soakFrames) return false;
  const rows = [];
  const origin = compareFlight ? host.performance.now() : null;
  const flightWindows = compareFlight ? [10, 110].map(startMinute => ({
    startMinute, endMinute: startMinute + 10, intervals: [], previousAt: null,
    previousFrame: null, activeSince: null, render: null, admission: null, missing: false,
  })) : [];
  let flightWindow = 0;
  const clearFlightInterval = () => {
    const window = flightWindows[flightWindow];
    if (window) {
      window.previousAt = null;
      window.activeSince = null;
    }
  };
  const recordFlightInterval = (at) => {
    const elapsed = at - origin;
    while (flightWindows[flightWindow] && elapsed > flightWindows[flightWindow].endMinute * 60_000) {
      const window = flightWindows[flightWindow++];
      const lastProgress = window.previousAt ?? window.activeSince;
      if (lastProgress != null && origin + window.endMinute * 60_000 - lastProgress > missingAfterMs) window.missing = true;
    }
    const window = flightWindows[flightWindow];
    if (!window || elapsed < window.startMinute * 60_000) return;
    const state = host.SF?.state;
    const render = state?.render;
    const frame = render?.worldSubmittedFrames;
    if (host.document?.visibilityState !== 'visible' || state?.mode !== 'flight' || !(state.timeScale > 0)
        || state.ui?.docked || state.ui?.screenStack?.length || state.ui?.agentFeedbackActive || state.ui?.fulfillmentBlackoutActive
        || render?.loadSession?.veil?.holdsSim || render?.loadSession?.holds?.sectorShellAdmission || render?.contextRecovery?.pending
        || render?.contextRecovery?.simPaused || (state.run?.kind === 'survival' && state.run.phase !== 'active')
        || (requiredRuleset && state.run?.ruleset !== requiredRuleset)) {
      clearFlightInterval();
      return;
    }
    const admission = render?.admissionRunGeneration;
    if (window.render !== render || window.admission !== admission || frame < window.previousFrame) {
      clearFlightInterval();
      window.render = render;
      window.admission = admission;
    }
    window.activeSince ??= at;
    if (at - (window.previousAt ?? window.activeSince) > missingAfterMs) window.missing = true;
    if (!Number.isSafeInteger(frame) || frame <= 0) return;
    if (window.previousAt != null) {
      // Wait for another completed world submission. A missed draw stays in the next real interval.
      if (frame === window.previousFrame) return;
      if (frame > window.previousFrame && at > window.previousAt) window.intervals.push(at, at - window.previousAt);
    }
    window.previousAt = at;
    window.previousFrame = frame;
  };
  let last = 0;
  const tick = (t) => {
    if (compareFlight) {
      recordFlightInterval(t);
      if (flightWindow === flightWindows.length) {
        host.document?.removeEventListener?.('visibilitychange', clearFlightInterval);
        return;
      }
    } else {
      if (last) {
        rows.push({ t, dt: t - last });
        if (rows.length > 5000) rows.splice(0, rows.length - 5000);
      }
      last = t;
    }
    host.requestAnimationFrame(tick);
  };
  if (compareFlight) host.document?.addEventListener?.('visibilitychange', clearFlightInterval);
  host.requestAnimationFrame(tick);
  // Owners for the long frames: the browser's long-animation-frame entries (>= 100 ms), with
  // their top scripts. A frame with little script time and no blocking task was not main-thread
  // game work (host starvation, GPU or compositor).
  const loaf = [];
  try {
    if (!compareFlight && typeof host.PerformanceObserver === 'function') {
      new host.PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (e.duration < 100) continue;
          loaf.push({ at: +e.startTime.toFixed(1), ms: +e.duration.toFixed(1), blocking: Math.round(e.blockingDuration || 0),
            scripts: (e.scripts || []).map((x) => ({ ms: +x.duration.toFixed(1), invoker: String(x.invoker || '').slice(0, 60),
              url: String(x.sourceURL || '').replace(/^.*\/(src|scripts|vendor)\//, '$1/').replace(/\?.*$/, ''), fn: x.sourceFunctionName || '' }))
              .sort((a, b) => b.ms - a.ms).slice(0, 3) });
          if (loaf.length > 2000) loaf.splice(0, loaf.length - 2000);
        }
      }).observe({ type: 'long-animation-frame', buffered: false });
    }
  } catch (_) { /* LoAF is evidence only */ }
  const summarize = (dts) => {
    dts.sort((a, b) => a - b);
    const q = (p) => (dts.length ? dts[Math.min(dts.length - 1, Math.max(0, Math.ceil(dts.length * p) - 1))] : null);
    return { count: dts.length, p50Ms: q(0.5), p95Ms: q(0.95), p99Ms: q(0.99),
      maxMs: dts.length ? dts[dts.length - 1] : null,
      longFrames: dts.filter((v) => v >= 50).length, veryLongFrames: dts.filter((v) => v >= 100).length };
  };
  host.__soakFrames = {
    reset() { rows.length = 0; last = 0; },
    dropRange(startMs, endMs) {
      for (let i = rows.length - 1; i >= 0; i--) if (rows[i].t >= startMs && rows[i].t <= endMs) rows.splice(i, 1);
      for (const window of flightWindows) {
        const intervals = window.intervals;
        let kept = 0;
        for (let i = 0; i < intervals.length; i += 2) {
          const at = intervals[i];
          const dt = intervals[i + 1];
          if (at >= startMs && at - dt <= endMs) continue;
          intervals[kept++] = at;
          intervals[kept++] = dt;
        }
        intervals.length = kept;
        if (window.activeSince != null && window.activeSince <= endMs) {
          window.previousAt = null;
          window.activeSince = null;
        }
      }
    },
    flightComparison() {
      if (!compareFlight) return null;
      return flightWindows.map(({ startMinute, endMinute, intervals, missing }, index) => {
        const dts = [];
        for (let i = 1; i < intervals.length; i += 2) dts.push(intervals[i]);
        dts.sort((a, b) => a - b);
        return { startMinute, endMinute, complete: flightWindow > index, missing,
          count: dts.length, p99Ms: dts.length ? dts[Math.ceil(dts.length * 0.99) - 1] : null };
      });
    },
    snapshot(windowMs = 10000) {
      const now = host.performance.now();
      return summarize(rows.filter((r) => now - r.t <= windowMs).map((r) => r.dt));
    },
    snapshotRange(startMs, endMs) {
      return summarize(rows.filter((r) => r.t >= startMs && r.t <= endMs).map((r) => r.dt));
    },
    // The first frames after a moment (the veil lift), in order: the first post-veil frame itself.
    firstFrames(startMs, n = 5) {
      return rows.filter((r) => r.t >= startMs).slice(0, n).map((r) => +r.dt.toFixed(1));
    },
    longFrameOwners(startMs, endMs) {
      return loaf.filter((e) => e.at + e.ms >= startMs && e.at <= endMs);
    },
  };
  return true;
}
