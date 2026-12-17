// Ordinary frame rate, on the record (referee, 2026-11-22). Every ten seconds of live flight the
// desktop build prints one line: frames per second, frame time p50/p95, the worst frame, world
// speed, the frame cap in force and the resolution scale. The shell (electron/main.cjs) appends it
// to the launch log and to userData/frame-rate-log.jsonl, so the next time the owner plays his
// real numbers exist without anyone asking him for anything (npm run check:owner-session reads them).
//
// A reader of the presentation host's frame-sample ring: presentationRunner publishes one numeric
// row per callback (only while a diagnostic subscribes) and this module consumes the presented,
// live rows from its own cursor into the one histogram below.
// Allocation-free between reports: a fixed histogram of frame intervals (1 ms buckets), a few
// counters, and one small JSON string every ten seconds.
const WINDOW_MS = 10000;
const BUCKETS = 256;
const hist = new Uint16Array(BUCKETS);
let windowStartMs = -1;
let windowSimStart = 0;
let lastPresentMs = -1;
let frames = 0;
let worstMs = 0;
let over50 = 0;
let over100 = 0;
let liveMs = 0;
let reports = 0;
let subscribedState = null;
let subscribedLog = null;

function reset(nowMs, simTime) {
  hist.fill(0);
  windowStartMs = nowMs;
  windowSimStart = simTime;
  frames = 0; worstMs = 0; over50 = 0; over100 = 0; liveMs = 0;
}

function percentile(p) {
  const want = Math.max(1, Math.ceil(frames * p));
  let seen = 0;
  for (let i = 0; i < BUCKETS; i++) {
    seen += hist[i];
    if (seen >= want) return i;
  }
  return BUCKETS - 1;
}

function noteLivePresent(state, nowMs, log) {
  const simTime = Number(state.simTime) || 0;
  if (windowStartMs < 0) reset(nowMs, simTime);
  if (lastPresentMs >= 0) {
    const dt = nowMs - lastPresentMs;
    // A gap of more than two seconds is a pause the live test missed (a hidden window), not a frame.
    if (dt > 0 && dt < 2000) {
      frames++;
      liveMs += dt;
      hist[dt >= BUCKETS - 1 ? BUCKETS - 1 : dt | 0]++;
      if (dt > worstMs) worstMs = dt;
      if (dt > 50) over50++;
      if (dt > 100) over100++;
    }
  }
  lastPresentMs = nowMs;
  if (liveMs < WINDOW_MS) return;
  const simAdvanced = simTime - windowSimStart;
  const render = state.render || {};
  const line = `{"schema":"spaceface.frameRate.v1","n":${++reports},"liveS":${(liveMs / 1000).toFixed(1)},"fps":${(frames / (liveMs / 1000)).toFixed(1)}`
    + `,"p50":${percentile(0.5)},"p95":${percentile(0.95)},"worst":${Math.round(worstMs)},"over50":${over50},"over100":${over100}`
    + `,"world":${simAdvanced >= 0 && simAdvanced < 60 ? (simAdvanced / (liveMs / 1000)).toFixed(3) : 'null'}`
    + `,"cap":${Number(render.frameCap) || 0},"scale":${Number.isFinite(render.dynResScale) ? Number(render.dynResScale).toFixed(2) : 'null'}`
    + `,"swarm":${state.run && state.run.arenaId ? `"round ${Number.isInteger(state.run.wave) ? state.run.wave : '?'}"` : 'null'}}`;
  reset(nowMs, simTime);
  try { (log || console.info)('[frame-rate]', line); } catch (_) { /* the recorder must never disturb the game */ }
}

/**
 * Subscribe this reader to the presentation host's frame-sample ring. Only presented rows are
 * judged: a presented+live row feeds the histogram, a presented non-live row resets the
 * interval, and cap-skip rows are read and passed over. Returns the unsubscribe function. One subscription
 * at a time owns the histogram window:
 * subscribing again replaces the state/log the report line reads.
 */
export function subscribeFrameRateLog(ring, state, log) {
  if (!ring || typeof ring.subscribe !== 'function' || typeof ring.readSince !== 'function') {
    return () => {};
  }
  subscribedState = state || null;
  subscribedLog = typeof log === 'function' ? log : null;
  let cursor = Number.isFinite(ring.seq) ? ring.seq : 0;
  const unsubscribe = ring.subscribe(() => {
    if (!subscribedState) return;
    cursor = ring.readSince(cursor, (_ring, index) => {
      if (_ring.columns.presented[index] !== 1) return;
      if (_ring.columns.live[index] !== 1) { lastPresentMs = -1; return; }
      noteLivePresent(subscribedState, _ring.columns.wallMs[index], subscribedLog);
    }).cursor;
  });
  let released = false;
  return () => {
    if (released) return;
    released = true;
    unsubscribe();
    if (subscribedState === state) { subscribedState = null; subscribedLog = null; }
  };
}
