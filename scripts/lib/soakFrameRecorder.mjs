// SOAK-1 frame recorder, installed into the game page with page.evaluate(installSoakFrameRecorder).
// Self-contained on purpose: Playwright ships the function's source into the page, so it may use
// nothing from this module's scope. Node tests pass a fake host.
//
// HITCH-HUNT-2: dropRange() lets the harness measure, then remove, a frame it caused itself (the
// forced HeapProfiler GC before each memory sample is one 150-400 ms frame), so no later window —
// a run-over sample a second after an after-60s sample, say — counts the harness's own stall as
// the game's.
export function installSoakFrameRecorder(host = globalThis) {
  if (host.__soakFrames) return false;
  const rows = [];
  let last = 0;
  const tick = (t) => {
    if (last) {
      rows.push({ t, dt: t - last });
      if (rows.length > 5000) rows.splice(0, rows.length - 5000);
    }
    last = t;
    host.requestAnimationFrame(tick);
  };
  host.requestAnimationFrame(tick);
  // Owners for the long frames: the browser's long-animation-frame entries (>= 100 ms), with
  // their top scripts. A frame with little script time and no blocking task was not main-thread
  // game work (host starvation, GPU or compositor).
  const loaf = [];
  try {
    if (typeof host.PerformanceObserver === 'function') {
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
    return { count: dts.length, p50Ms: q(0.5), p95Ms: q(0.95), maxMs: dts.length ? dts[dts.length - 1] : null,
      longFrames: dts.filter((v) => v >= 50).length, veryLongFrames: dts.filter((v) => v >= 100).length };
  };
  host.__soakFrames = {
    reset() { rows.length = 0; last = 0; },
    dropRange(startMs, endMs) {
      for (let i = rows.length - 1; i >= 0; i--) if (rows[i].t >= startMs && rows[i].t <= endMs) rows.splice(i, 1);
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
