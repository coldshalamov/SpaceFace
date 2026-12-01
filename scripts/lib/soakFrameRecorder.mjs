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
  };
  return true;
}
