// Pure maths for the page bench (crowd-test.mjs --page): the frame split, window
// summaries, GPU-window deltas, the invalid-run rules and the CSV line. No imports
// from the game, no clocks, no I/O: node --test can hold every rule to account
// without launching anything (pageBenchMath.test.mjs).
import { FRAME_MS, summary } from './crowdRig.mjs';

// The same bar the headless arm uses: flown wu over steps/60 seconds (crowd-test.mjs:267).
export const FLY_WU_PER_SEC = 20;
const fin = (v) => (Number.isFinite(v) ? v : 0);

/**
 * One hitch-recorder sample split into the five reported buckets. The page already
 * times these lanes: prepare is scene/entity sync before draw, draw is
 * renderer.render, post is the post chain moved out of draw, vfx and ui are their
 * own lanes inside presentation (frameTruth.js:29-34, perfRuntime.js:1026-1042).
 * drawMs here is draw submission including the post chain (renderDrawMs +
 * renderPostMs = the draw total by construction, perfRuntime.js:1038-1039).
 * Everything else in the callback (feel, apply, misc) lands in restMs.
 */
export function splitFrameMs(sample = {}) {
  const syncMs = fin(sample.renderPrepareMs);
  const drawMs = fin(sample.renderDrawMs) + fin(sample.renderPostMs);
  const effectsMs = fin(sample.vfxMs);
  const hudMs = fin(sample.uiMs);
  const callbackMs = fin(sample.callbackMs);
  return { syncMs, drawMs, effectsMs, hudMs,
    restMs: Math.max(0, callbackMs - syncMs - drawMs - effectsMs - hudMs), callbackMs };
}

/** summary() over one numeric column of row objects; [] summarises to nulls. */
export function colSummary(rows, key) {
  return summary(rows.map((r) => r?.[key]).filter(Number.isFinite));
}

/**
 * Intervals between two presented pictures, from their own timestamps, so a gap in
 * which nothing was presented is one long interval, not hidden between callbacks.
 * Rows arrive in callback order (presentationRunner.js:2102); unpresented rows pass.
 */
export function presentedIntervalsMs(rows) {
  const out = [];
  let prev = null;
  for (const r of rows || []) {
    if (r?.framePresented === false) continue;
    const at = Number.isFinite(r?.at) ? r.at : r?.frameWallMs;
    if (!Number.isFinite(at) || (prev != null && at < prev)) continue;
    if (prev != null && at > prev) out.push(at - prev);
    prev = at;
  }
  return out;
}

/**
 * The fixed bar, never the screen's own period: the share of presented intervals
 * under 16.7 ms, and the share of time those intervals hold. A run presenting at
 * 27 fps scores 0 on both, however steady it is.
 */
export function under16_7(intervalsMs) {
  const good = (intervalsMs || []).filter((v) => Number.isFinite(v) && v > 0);
  if (!good.length) return { share: null, timeShare: null };
  const under = good.filter((v) => v < FRAME_MS);
  const r = (x) => Math.round(x * 1000) / 1000;
  return { share: r(under.length / good.length),
    timeShare: r(under.reduce((a, b) => a + b, 0) / good.reduce((a, b) => a + b, 0)) };
}

/**
 * One worker turn split honestly: ms per turn is the turn's stepsMs whole, ms per
 * step divides it by the steps the turn executed (laneSimulationService.js:2757-2763).
 * A turn that executed nothing has no per-step cost to divide.
 */
export function summarizeTurns(turns) {
  const list = turns || [];
  const perStep = [];
  for (const t of list) if (Number.isFinite(t?.stepsMs) && t.steps > 0) perStep.push(t.stepsMs / t.steps);
  return { turns: list.length, turnMs: colSummary(list, 'stepsMs'), stepMs: summary(perStep) };
}

/** The longest single gap between presented frames, or null with no intervals. */
export function longestGapMs(intervalsMs) {
  const good = (intervalsMs || []).filter(Number.isFinite);
  return good.length ? Math.max(...good) : null;
}

/**
 * GPU totals for one window from two getSplitSummary() snapshots (gpuTimers.js:650-663):
 * each group's window average is the sample-weighted difference, so the warm-up
 * baked into the first snapshot does not dilute the measured minute.
 */
export function gpuWindowDelta(start, end) {
  if (!end) return null;
  const out = {};
  for (const [group, e] of Object.entries(end)) {
    const s = start?.[group];
    const dSamples = (e.samples || 0) - (s?.samples || 0);
    const weighted = (v, n) => (Number.isFinite(v) && v >= 0 && n > 0 ? v * n : 0);
    out[group] = { samples: dSamples,
      avgMs: dSamples > 0 ? Math.round((weighted(e.avg, e.samples) - weighted(s?.avg, s?.samples)) / dSamples * 1000) / 1000 : null,
      maxMs: Number.isFinite(e.max) && e.max >= 0 ? e.max : null };
  }
  return out;
}

// ── invalid runs ─────────────────────────────────────────────────────────────
// Evidence the runner assembles from one measured window:
//   { seconds, flownWu, burningMax, shotsFired, grabs, playerDied, resultsSeen,
//     frameCount, targetFull, targetLight, liveMeanFull, liveMeanLight }
// One rule per line is deliberate: the mutation check neutralises one `when` at a
// time (see REPORT.md) and the matching test must then fail.
function crowdShort(e) {
  const short = (target, mean) => target > 0 && !(mean >= target * 0.95);
  return short(e.targetFull, e.liveMeanFull) || short(e.targetLight, e.liveMeanLight);
}
export const INVALID_RULES = [
  { id: 'pilot-did-not-fly', when: (e) => !(e.flownWu >= FLY_WU_PER_SEC * e.seconds), message: (e) => `the pilot hardly flew (${Math.round(fin(e.flownWu))} wu in ${e.seconds}s)` },
  { id: 'nothing-burned', when: (e) => !(e.burningMax > 0), message: () => 'nothing burned in the measured window' },
  { id: 'no-shot-fired', when: (e) => !e.holdFire && !(e.shotsFired > 0), message: () => 'no shot was fired in the measured window' },
  { id: 'pilot-died', when: (e) => e.playerDied === true, message: () => 'the pilot died in the measured window' },
  { id: 'results-screen', when: (e) => e.resultsSeen === true, message: () => 'a results or leave-flight screen showed in the measured window' },
  { id: 'crowd-not-held', when: (e) => crowdShort(e), message: (e) => `crowd not held (full mean ${e.liveMeanFull} of ${e.targetFull}, light mean ${e.liveMeanLight} of ${e.targetLight})` },
  { id: 'no-frames', when: (e) => !(e.frameCount > 0), message: () => 'no page frames were recorded in the measured window' },
];
/** Why a window's numbers must not be read, or [] when they can. */
export function invalidReasons(evidence) {
  return INVALID_RULES.filter((r) => r.when(evidence)).map((r) => r.message(evidence));
}

// ── CSV: one line for the whole run (both fights), commit first ─────────────
const HEADLINE = ['stepP95Ms', 'frameP95Ms', 'under16_7', 'under16_7_time_share', 'longestGapMs', 'gpuTotalAvgMs',
  'drawCallsP50', 'trianglesP50', 'programsP50', 'status'];
export const CSV_COLUMNS = ['commit', 'dateIso', 'secondsPerFight', 'targetFull', 'targetLight',
  ...HEADLINE.map((k) => `swarm_${k}`), ...HEADLINE.map((k) => `adventure_${k}`),
  'swarm_liveFullMean', 'swarm_liveLightMean', 'adventure_liveFullMean', 'adventure_liveLightMean',
  'swarm_burningMax', 'adventure_burningMax', 'swarm_shotsFired', 'adventure_shotsFired',
  'swarm_grabs', 'adventure_grabs', 'swarm_flownWu', 'adventure_flownWu'];
export const csvHeader = () => CSV_COLUMNS.join(',');
const cell = (v) => (v == null || !Number.isFinite(v) ? '' : String(Math.round(v * 1000) / 1000));
const idCell = (v) => String(v ?? 'unknown').replace(/[,\r\n]/g, '_');

/** The single CSV line for a page-bench report; fight summaries carry plain numbers. */
export function csvLine(report) {
  const s = report.fights?.swarm || {}, a = report.fights?.adventure || {};
  const values = [idCell(report.commit), idCell(report.startedAtIso), cell(report.secondsPerFight),
    cell(report.target?.full), cell(report.target?.light),
    ...HEADLINE.map((k) => (k === 'status' ? idCell(s[k]) : cell(s[k]))),
    ...HEADLINE.map((k) => (k === 'status' ? idCell(a[k]) : cell(a[k]))),
    cell(s.liveFullMean), cell(s.liveLightMean), cell(a.liveFullMean), cell(a.liveLightMean),
    cell(s.burningMax), cell(a.burningMax), cell(s.shotsFired), cell(a.shotsFired),
    cell(s.grabs), cell(a.grabs), cell(s.flownWu), cell(a.flownWu)];
  if (values.length !== CSV_COLUMNS.length) throw new Error('csv column drift');
  return values.join(',');
}
