import { evaluateGate, GOD_SUB_ROWS } from '../simBenchGodLoad.mjs';

export const id = 'profile';

const ADVENTURE_ROW_IDS = ['sg02.syncStatic', 'physics.sweep.setup', 'plants', 'titles', 'world'];
const r2 = (v) => Math.round(v * 100) / 100;

async function observeHitches(profiler, state) {
  // Map each GC pause to the measured reply span it overlapped.
  const gcPauses = [];
  const hitch = { windows: [], candidates: [] };
  const { PerformanceObserver } = await import('node:perf_hooks');
  const observer = new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      gcPauses.push({ start: e.startTime, ms: e.duration, kind: e.detail ? e.detail.kind : e.kind });
    }
  });
  observer.observe({ entryTypes: ['gc'] });
  return {
    afterStep(at, t0, dt) {
      hitch.windows.push({ start: t0, end: t0 + dt, tick: state.tick });
      // Keep the 10 worst steps only, so their profile buckets can be read now (the
      // profiler retains the last tick only). At most a few dozen lastTick() calls, not
      // one per measured step: the extra allocation would perturb the GC being measured.
      const smallest = hitch.candidates.length >= 10 ? hitch.candidates[hitch.candidates.length - 1] : null;
      if (!smallest || dt > smallest.ms) {
        // Read the profiler once: its retained tick and its buckets are the same step, so the
        // printed tick names the step whose buckets are listed (the reply carries no sim tick
        // of its own). Falls back to the host's tick when nothing was profiled this arm.
        const last = profiler.lastTick();
        const top = last.systems
          .slice().sort((a, b) => b.ms - a.ms).slice(0, 3)
          .map((row) => ({ id: row.id, ms: row.ms }));
        hitch.candidates.push({ tick: last.simTick ?? state.tick, at, ms: dt, top });
        hitch.candidates.sort((a, b) => b.ms - a.ms);
        if (hitch.candidates.length > 10) hitch.candidates.length = 10;
      }
    },
    afterRun(out, times) {
      // Flush entries the observer has not delivered yet (the loop's last setImmediate may have
      // run before the final pause was queued), then keep only pauses inside the measured span.
      for (const e of observer.takeRecords()) {
        gcPauses.push({ start: e.startTime, ms: e.duration, kind: e.detail ? e.detail.kind : e.kind });
      }
      observer.disconnect();
      const windows = hitch.windows;
      const spanStart = windows.length ? windows[0].start : 0;
      const spanEnd = windows.length ? windows[windows.length - 1].end : 0;
      const pauses = gcPauses.filter((g) => g.start < spanEnd && g.start + g.ms > spanStart);
      const stepOf = (g) => {
        // The pause's start, or the step it overlaps when it began in the gap before one.
        let lo = 0; let hi = windows.length - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          const w = windows[mid];
          if (g.start < w.start) hi = mid - 1;
          else if (g.start >= w.end) lo = mid + 1;
          else return mid;
        }
        for (let k = 0; k < windows.length; k++) {
          if (g.start < windows[k].end && g.start + g.ms > windows[k].start) return k;
        }
        return null;
      };
      const longSteps = [];
      for (let k = 0; k < times.length; k++) if (times[k] > 33) longSteps.push(k);
      let longWithGc5 = 0;
      for (const k of longSteps) {
        const w = windows[k];
        if (pauses.some((g) => g.ms >= 5 && g.start < w.end && g.start + g.ms > w.start)) longWithGc5++;
      }
      const fraction = longSteps.length ? longWithGc5 / longSteps.length : 0;
      const kindCounts = {};
      for (const g of pauses) kindCounts[g.kind] = (kindCounts[g.kind] || 0) + 1;
      out.gcHitch = {
        pauseCount: pauses.length,
        totalMs: r2(pauses.reduce((a, g) => a + g.ms, 0)),
        maxMs: r2(Math.max(0, ...pauses.map((g) => g.ms))),
        over5ms: pauses.filter((g) => g.ms >= 5).length,
        kinds: kindCounts,
        longSteps: longSteps.length,
        longStepsWithGc5: longWithGc5,
        fraction: Math.round(fraction * 10000) / 10000,
        verdict: fraction >= 0.5 ? 'allocation' : 'bursts',
        windowMs: r2(spanEnd - spanStart),
        pauses: pauses.map((g) => {
          const at = stepOf(g);
          return { tick: at == null ? null : windows[at].tick, start: r2(g.start), ms: r2(g.ms), kind: g.kind };
        }),
      };
      out.worstSteps = hitch.candidates.map((c) => ({ tick: c.tick, at: c.at, ms: r2(c.ms), top: c.top }));
    },
    dispose() {
      observer.disconnect();
    },
  };
}

export async function collect({ argv, scene, profile, profiler, state }) {
  if (!profile && argv.gc !== true) return null;
  const row = argv.gc === true ? await observeHitches(profiler, state) : {};
  if (profile) {
    row.finish = (out) => {
      if (out.godLoad) {
        const rows = new Map(profiler.snapshot().systems.map((r) => [r.id, r]));
        out.godLoad.subRows = Object.fromEntries(GOD_SUB_ROWS.map((id) => {
          const r = rows.get(id);
          return [id, r ? { msPerTick: r.meanMsPerTick, p95: r.p95, max: r.max } : null];
        }));
      }
      const snap = profiler.snapshot();
      out.profileStep = snap.step;
      out.allocation = snap.allocation;
      out.gc = snap.gc;
      if (scene === 'adventure') {
        // The Adventure opening's known per-tick taxes, read before the 0.004 ms filter drops
        // them; a row that never ran reports zero instead of vanishing.
        out.adventureRows = ADVENTURE_ROW_IDS.map((id) => {
          const s = snap.systems.find((row) => row.id === id);
          return { id, msPerTick: s ? s.meanMsPerTick : 0, p50: s ? s.p50 : 0, p95: s ? s.p95 : 0, max: s ? s.max : 0, calls: s ? s.calls : 0 };
        });
      }
      out.systems = snap.systems.filter((s) => s.meanMsPerTick >= 0.004)
        .sort((a, b) => b.meanMsPerTick - a.meanMsPerTick)
        .map((s) => ({ id: s.id, nested: s.nested, msPerTick: s.meanMsPerTick, p50: s.p50, p95: s.p95, max: s.max, calls: s.calls }));
      out.topLevelMsPerTick = r2(snap.topLevelMeasuredMs / Math.max(1, snap.ticksMeasured));
      out.systemsMeasured = snap.systemsMeasured;
    };
  }
  return row;
}

export function format(res, { section, argv, emitResult, load }) {
  if (section === 'comparison' && argv.gc === true) {
    const { pauses, ...agg } = res.gcHitch || {};
    return { lines: [
      `  ${res.label} arm hitch: >16.7 ${res.over16}/${res.ticks} >33 ${res.over33}/${res.ticks} gc ${JSON.stringify(agg)}`,
    ] };
  }
  if (section !== 'detail') return;
  const TOP = Number(argv.top || 34);
  const lines = [];
  if (res.systems) {
    lines.push(`per-system (ms per step, measured span; ${res.systemsMeasured} rows, top-level sum ${res.topLevelMsPerTick}):`);
    for (const s of res.systems.slice(0, TOP)) lines.push(`  ${(s.nested ? '. ' : '') + s.id}`.padEnd(40) + String(s.msPerTick).padStart(8) + '   p50 ' + String(s.p50).padStart(7) + '  p95 ' + String(s.p95).padStart(7) + '  max ' + String(s.max).padStart(7));
    const rest = res.systems.slice(TOP).filter((s) => !s.nested);
    lines.push(`  (${rest.length} more top-level rows: ${r2(rest.reduce((a, s) => a + s.msPerTick, 0))} ms)`);
  }
  if (res.adventureRows && !emitResult) {
    lines.push('adventure rows:');
    for (const r of res.adventureRows) lines.push(`  ${r.id}`.padEnd(24) + `mean ${r.msPerTick}  p50 ${r.p50}  p95 ${r.p95}  max ${r.max}  calls ${r.calls}`);
  }
  if (res.gcHitch && !emitResult) {
    lines.push('worst steps (tick: sim tick of the measured step when profiling, host tick otherwise; total ms, top 3 profile buckets):');
    for (const s of res.worstSteps) {
      const top = s.top.length ? s.top.map((t) => `${t.id} ${t.ms}`).join(', ') : '(no --profile buckets)';
      lines.push(`  tick ${String(s.tick).padStart(6)}  ${String(s.ms).padStart(8)} ms  ${top}`);
    }
    const gh = res.gcHitch;
    lines.push(`gc pauses ${gh.pauseCount}  total ${gh.totalMs} ms  max ${gh.maxMs} ms  >=5 ms ${gh.over5ms}`);
    lines.push(`long steps (>33 ms) with a gc pause >=5 ms: ${gh.longStepsWithGc5}/${gh.longSteps} (${r2(gh.fraction * 100)} %) -> ${gh.verdict}`);
  }
  if (res.godLoad) {
    const g = res.godLoad;
    lines.push(`god load: bolts mean ${g.boltsMean} max ${g.boltsMax} (target ${g.target.bolts}), hulls mean ${g.hullsMean} (target ${g.target.hulls}), chunks max ${g.chunksMax} (target ${g.target.chunks}), hits/s ${g.hitsPerSecond}, rof x${g.rofMultFinal}`);
    for (const [id, r] of Object.entries(g.subRows)) lines.push(`  ${id.padEnd(34)} ${r ? `${r.msPerTick} ms/tick  p95 ${r.p95}  max ${r.max}` : '(row absent)'}`);
  }
  if (load.gateMs != null) {
    const verdict = evaluateGate(res.meanMs, load.gateMs);
    lines.push(verdict.message);
    return { lines, exitCode: verdict.ok ? 0 : 1 };
  }
  return { lines };
}
