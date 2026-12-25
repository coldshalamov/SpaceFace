// HITCH-RECORDER-1: the one frame recorder. presentationRunner builds one sample per presented
// frame and hands it here once; that sample feeds the bounded worst-frame ring and the wave proof
// (every build), and in a development build the same sample also feeds the frame-truth trace as
// detail. The per-frame path is intentionally tiny: update O(1) counters, compare two numbers, and
// occasionally notice a shader-program count change. It never waits on, flushes or polls anything;
// report assembly/JSON/storage happens only when the page hides or unloads.

import { setHitchTelemetrySink } from './hitchTelemetry.js';
import { wallNowMs as nowMs } from './wallNow.js';
import { classifyRingFrame, HITCH_RING_CLASSES } from './hitchClassifier.js';
import { bootLedger, loadReport } from './loadSession.js';
import { createTimingHistogram, observeTiming, timingPercentile } from './timingHistogram.js';

// The worst-frame ring is the player-build part: always on, a typed-array ring, written with the
// session summary when the page hides or unloads. Everything else (frame-truth traces, the
// 750 ms auto report, the Ctrl+Shift+H hotkey, PerformanceObserver notes, the window.SF and
// __SF_HITCH_RECORDER__ handles) is dev tooling: a player bundle publishes no globals.
const DEV_TOOLING = (typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__);
export const HITCH_RING_SIZE = 256;
export const HITCH_RING_MIN_MS = 25;
export const HITCH_RING_SCHEMA = 'spaceface.hitchRing.v1';
export const WAVE_PROOF_SCHEMA = 'spaceface.waveProof.v1';
export const HITCH_RING_SESSION_LIMIT = 3;
// The lane save copies every `sf.` localStorage key into the worker payload on save and load, so
// the ring lives outside that namespace. Old builds wrote `sf.hitchRing.*`; those rows are swept
// once per recorder so an existing player's save quota comes back.
export const HITCH_RING_KEY_PREFIX = 'spaceface.hitchRing.';
const HITCH_RING_LEGACY_KEY_PREFIX = 'sf.hitchRing.';

// The recorder saves reports silently. A toast is a developer aid, opt-in only (localStorage sf.hitchToast = '1'):
// a player must never be told on screen that the game just stuttered.
function hitchToastsWanted() {
  try { return globalThis.localStorage?.getItem?.('sf.hitchToast') === '1'; } catch { return false; }
}

export const HITCH_TRIGGER_MS = 750;
export const HITCH_AUTOSAVE_RATE_LIMIT_MS = 20_000;
export const HITCH_REPORT_SCHEMA = 'spaceface.hitchReport.v1';
export const HITCH_BROWSER_REPORT_LIMIT = 3;

const COST_RING_SIZE = 1800;
const HOST_MEMORY_POLL_MS = 1000;
const REPORT_MAX_BROWSER_CHARS = 12 * 1024 * 1024;
const PROOF_LANES = ['renderPrepareMs', 'renderDrawMs', 'renderPostMs', 'callbackMs', 'idleOrGpuWaitMs', 'workerStepsMs', 'vfxMs', 'feelMs', 'uiMs', 'applyMs', 'drawCalls', 'programSwitches',
  'materialSwitches'];
// Launch rows in the proof: the first eight launches of the page, the cold one always among them.
const LAUNCH_ROW_LIMIT = 8;
const LAUNCH_WATCH_MS = 20_000;
// A picture this late is written down with everything that could have caused it.
const LONG_GAP_MS = 250;
const LONG_GAP_LIMIT = 24;
// Numeric sample fields the host frame-sample ring carries under the same names the frame-truth
// trace ingests; the ring pump copies these columns into one reusable scratch sample per row.
const RING_DETAIL_FIELDS = ['wallMs', 'frameDtMs', 'presentMs', 'callbackMs', 'renderMs', 'renderPrepareMs',
  'renderDrawMs', 'renderPostMs', 'uiMs', 'vfxMs', 'feelMs', 'inputToPhotonMs', 'inputStampMs', 'steps',
  'simTimeS', 'tick', 'applyMs', 'simStepP99Ms', 'wakeLateP99Ms', 'stallMs', 'drawCalls', 'trianglesK',
  'heapMB', 'programCount', 'programSwitches', 'materialSwitches', 'opaqueDraws', 'litMaterials',
  'effectMaterials', 'replyAgeMs', 'workerWorkMs', 'workerStepsMs', 'workerPackMs', 'playoutDelayMs',
  'extrapolateMs', 'bufferDepthPacks', 'playbackRate', 'timeScale', 'poseEpoch', 'presentedTimeS',
  'simGapApplications', 'simGapHeldFrames', 'popIn'];
const GPU_LANES = ['gpuShadowMs', 'gpuWorldMs', 'gpuAoMs', 'gpuAtmoMs', 'gpuBloomMs', 'gpuCompositeMs', 'gpuTotalMs'];
const MAX_PENDING_GPU_ROWS = 8;
const PACE_WINDOW_MS = 10_000;
const PACE_SAMPLE_INTERVAL_MS = 16;
const PACE_SAMPLES = Math.ceil(PACE_WINDOW_MS / PACE_SAMPLE_INTERVAL_MS) + 2;

function percentile(sorted, q) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
}

function uint16Count(value) {
  return Number.isFinite(value) ? Math.min(65535, Math.max(0, Math.round(value))) : 0;
}

function reportFilename(date = new Date()) {
  return `hitch-${date.toISOString().replace(/[:.]/g, '-')}.json`;
}

function safeString(value, max = 160) {
  return typeof value === 'string' ? value.slice(0, max) : null;
}

function sanitizeDetail(kind, detail) {
  if (!detail || typeof detail !== 'object') return null;
  const out = {};
  for (const [key, value] of Object.entries(detail)) {
    if (Number.isFinite(value)) out[key] = value;
    else if (typeof value === 'string') out[key] = value.slice(0, 160);
    else if (typeof value === 'boolean' || value == null) out[key] = value;
  }
  if (kind === 'long-animation-frame' && Array.isArray(detail.scripts)) {
    out.scripts = detail.scripts.slice(0, 3).map((script) => ({
      duration: Number.isFinite(script?.duration) ? script.duration : 0,
      invoker: safeString(script?.invoker, 120),
      sourceURL: safeString(script?.sourceURL, 160),
    }));
  }
  return out;
}

function browserDb(win) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const request = win.indexedDB.open('spaceface-hitch-reports', 1);
    request.onupgradeneeded = () => {
      try { request.result.createObjectStore('reports', { keyPath: 'id' }); } catch (_) { /* exists */ }
    };
    request.onsuccess = () => { settled = true; resolve(request.result); };
    request.onerror = () => { if (!settled) reject(request.error || new Error('indexedDB open failed')); };
    request.onblocked = () => { if (!settled) reject(new Error('indexedDB open blocked')); };
  });
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('indexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('indexedDB transaction aborted'));
  });
}

async function idbStoreReport(win, record) {
  const db = await browserDb(win);
  try {
    const tx = db.transaction('reports', 'readwrite');
    tx.objectStore('reports').put(record);
    await transactionDone(tx);
    const keys = await new Promise((resolve, reject) => {
      const read = db.transaction('reports', 'readonly').objectStore('reports').getAllKeys();
      read.onsuccess = () => resolve(read.result || []);
      read.onerror = () => reject(read.error || new Error('indexedDB keys failed'));
    });
    keys.sort();
    if (keys.length > HITCH_BROWSER_REPORT_LIMIT) {
      const trim = db.transaction('reports', 'readwrite');
      const store = trim.objectStore('reports');
      for (const key of keys.slice(0, keys.length - HITCH_BROWSER_REPORT_LIMIT)) store.delete(key);
      await transactionDone(trim);
    }
  } finally {
    try { db.close(); } catch (_) { /* already closing */ }
  }
}

function idbListReports(win) {
  return browserDb(win).then((db) => new Promise((resolve, reject) => {
    const read = db.transaction('reports', 'readonly').objectStore('reports').getAll();
    read.onsuccess = () => {
      try { db.close(); } catch (_) { /* closed */ }
      resolve((read.result || []).sort((a, b) => String(a.id).localeCompare(String(b.id))));
    };
    read.onerror = () => {
      try { db.close(); } catch (_) { /* closed */ }
      reject(read.error || new Error('indexedDB read failed'));
    };
  }));
}

function localStorageStoreReport(win, record) {
  const indexKey = 'sf.hitchReports.index';
  const key = `sf.hitchReport.${record.id}`;
  let index = [];
  try { index = JSON.parse(win.localStorage.getItem(indexKey) || '[]'); } catch (_) { index = []; }
  if (!Array.isArray(index)) index = [];
  index = index.filter((id) => id !== record.id);
  index.push(record.id);
  while (index.length > HITCH_BROWSER_REPORT_LIMIT) {
    const old = index.shift();
    try { win.localStorage.removeItem(`sf.hitchReport.${old}`); } catch (_) { /* storage gated */ }
  }
  win.localStorage.setItem(key, record.text);
  win.localStorage.setItem(indexKey, JSON.stringify(index));
}

function localStorageListReports(win) {
  const out = [];
  let index = [];
  try { index = JSON.parse(win.localStorage.getItem('sf.hitchReports.index') || '[]'); } catch (_) { index = []; }
  if (!Array.isArray(index)) return out;
  for (const id of index) {
    try {
      const text = win.localStorage.getItem(`sf.hitchReport.${id}`);
      if (!text) continue;
      let report = null;
      try { report = JSON.parse(text); } catch (_) { report = null; }
      out.push({ id, capturedAtIso: report?.capturedAtIso || null, reason: report?.reason || null, bytes: text.length, report });
    } catch (_) { /* one corrupt row does not hide the others */ }
  }
  return out;
}

async function storeBrowserReport(win, record) {
  if (record.text.length > REPORT_MAX_BROWSER_CHARS) {
    throw new Error(`hitch report too large for browser storage (${record.text.length} chars)`);
  }
  if (win.indexedDB && typeof win.indexedDB.open === 'function') {
    try {
      await idbStoreReport(win, record);
      return { ok: true, backend: 'indexeddb', id: record.id, bytes: record.text.length };
    } catch (_) { /* fall through to localStorage */ }
  }
  try {
    localStorageStoreReport(win, record);
    return { ok: true, backend: 'localstorage', id: record.id, bytes: record.text.length };
  } catch (error) {
    return { ok: false, backend: 'browser', error: String(error && error.message || error).slice(0, 160) };
  }
}

async function listBrowserReports(win) {
  if (win.indexedDB && typeof win.indexedDB.open === 'function') {
    try {
      const rows = await idbListReports(win);
      if (rows.length) {
        return rows.slice(-HITCH_BROWSER_REPORT_LIMIT).map((row) => {
          let report = null;
          try { report = JSON.parse(row.text); } catch (_) { report = null; }
          return {
            id: row.id,
            capturedAtIso: row.capturedAtIso || report?.capturedAtIso || null,
            reason: row.reason || report?.reason || null,
            bytes: row.bytes || row.text?.length || 0,
            backend: 'indexeddb',
            report,
          };
        });
      }
    } catch (_) { /* localStorage may still carry a fallback report */ }
  }
  return localStorageListReports(win).map((row) => ({ ...row, backend: 'localstorage' }));
}

export function ensureHitchRecorder(state, options = {}) {
  if (state && state.hitchRecorder && state.hitchRecorder.__spacefaceHitchRecorderV1) {
    return state.hitchRecorder;
  }
  if (!state || typeof state !== 'object') throw new TypeError('ensureHitchRecorder requires state');
  const dev = options.devTooling === undefined ? DEV_TOOLING : options.devTooling === true;
  // Development detail: the frame-truth trace the same sample feeds. Absent in a player bundle,
  // where every detail path below (rates, host memory, cost, trace events, captures) is skipped.
  const frameTruth = dev ? (options.frameTruth || state.frameTruth || null) : null;
  // Host frame-sample ring (dev detail feed). When the presentation host publishes one, the
  // frame-truth trace below is fed from ring rows; without one, observeFrame feeds it directly.
  // `let` because a replacement runner (recovery) re-points the singleton at its own ring via
  // setFrameRing below; the mint-time ring belongs to the runner that minted it.
  let frameSampleRing = options.frameSampleRing || null;
  let unsubscribeFrameRing = null;
  const bus = options.bus || state.bus || null;
  const win = options.windowTarget || (typeof window !== 'undefined' ? window : null);
  const shell = options.shell || (win && win.spacefaceShell) || null;
  const clock = typeof options.nowMs === 'function' ? options.nowMs : nowMs;

  const costValues = new Float64Array(COST_RING_SIZE);
  let costHead = 0;
  let costCount = 0;
  let costTotal = 0;
  let costMax = 0;
  let lastCostMs = 0;

  let lastAutoSaveAtMs = -Infinity;
  let lastManualSaveAtMs = -Infinity;
  let captureInFlight = null;
  let captureCount = 0;
  let lastSaveResult = null;
  let lastProgramCount = -1;
  let hostMemoryMB = 0;
  const processes = Object.create(null);
  const memoryCheckpoints = [];
  let workerHeapMiB = null;
  let hostMemoryLastPollAtMs = -Infinity;
  let hostMemoryPollPending = false;
  let spawnSecond = -1;
  let killSecond = -1;
  let spawnCount = 0;
  let killCount = 0;
  let spawnLastCompleted = 0;
  let killLastCompleted = 0;
  let shipCountEstimate = 0;
  let shipCountLastScanAtMs = -Infinity;
  let destroyed = false;

  // Worst-frame ring: the HITCH_RING_SIZE slowest frames of the session (not the latest), plus
  // the session frame-rate summary. Typed arrays only; strings appear at write time.
  const ringMs = new Float32Array(HITCH_RING_SIZE);
  const ringCallbackMs = new Float32Array(HITCH_RING_SIZE);
  const ringStallMs = new Float32Array(HITCH_RING_SIZE);
  const ringWallMs = new Float64Array(HITCH_RING_SIZE);
  const ringTick = new Uint32Array(HITCH_RING_SIZE);
  const ringSteps = new Uint8Array(HITCH_RING_SIZE);
  const ringClass = new Uint8Array(HITCH_RING_SIZE);
  const ringAutosaveMs = new Float32Array(HITCH_RING_SIZE);
  const ringLanes = PROOF_LANES.map(() => new Float32Array(HITCH_RING_SIZE));
  const ringGpuLanes = GPU_LANES.map(() => new Float32Array(HITCH_RING_SIZE));
  const ringGpuSeq = new Uint32Array(HITCH_RING_SIZE);
  const ringDrawCalls = new Uint16Array(HITCH_RING_SIZE);
  const ringTriangles = new Uint16Array(HITCH_RING_SIZE);
  const ringPrograms = new Uint16Array(HITCH_RING_SIZE);
  const pendingGpuSlots = new Uint16Array(MAX_PENDING_GPU_ROWS);
  const gpuOrigin = {};
  let pendingGpuCount = 0;
  let gpuSource = null;
  let retiredGpuSummary = null;
  const frameTiming = createTimingHistogram(64, 1);
  const laneTiming = PROOF_LANES.map((key) => key.endsWith('Ms')
    ? createTimingHistogram() : createTimingHistogram(4096, 1));
  const inputTiming = createTimingHistogram();
  let lastInputStamp = null;
  let lastPresentedAtMs = null;
  let proofEpoch = null;
  let simStepP99Ms = null, presentedFrameMs = null, lastCallbackMs = 0;
  let wakeLateP99Ms = null;
  let autosaveMainMs = 0;
  let pendingAutosaveMs = 0;
  const paceTimes = new Float64Array(PACE_SAMPLES);
  const paceTicks = new Float64Array(PACE_SAMPLES);
  let paceFirst = 0;
  let paceCount = 0;
  let paceLastTick = 0;
  let worstTicksPerSecond = null;
  let ringCount = 0;
  let ringMinSlot = 0;
  let ringMinMs = 0;
  const ringClassCounts = new Uint32Array(HITCH_RING_CLASSES.length);
  // Cumulative GL submissions survive eviction from the worst-frame ring.
  // Attribute deltas even when the active program count stayed flat.
  const gpuFields = ['shaderCompiles', 'programLinks', 'textureUploads', 'bufferUploads', 'uploadBytes'];
  const gpuRows = gpuFields.map(() => new Float32Array(HITCH_RING_SIZE));
  const gpuLast = new Float64Array(gpuFields.length);
  const gpuDelta = new Float64Array(gpuFields.length);
  let submissionSource = null;
  const ringCtx = { programDelta: 0, uploadEvents: 0, heapDropMB: 0, autosaveMs: 0 };
  let ringFrames = 0;
  let ringTotalMs = 0;
  let ringOverFrames = 0;
  let ringWorstMs = 0;
  let ringLastHeapMB = -1;
  let ringUploadEvents = 0;
  let ringLegacySwept = false;
  const ringStartedAtMs = clock();
  const ringStartedIso = new Date().toISOString();
  const ringSessionId = `ring-${ringStartedIso.replace(/[:.]/g, '-')}`;
  // The long gaps, each with the last shader built, the bytes sent and the simulation's step.
  const longGaps = [];
  const longTasks = [];
  const gap = { bytes: 0, links: 0, stepMs: 0, stallMs: 0, callbackMs: 0 };
  const listeners = [];
  // The launch clock, in every build: from the press that asks for a run to the picture lifting,
  // then the longest frozen moment in the next twenty seconds. Wall time on the page only.
  const launchRows = [];
  let launchPress = null;       // a press still waiting for control, with any armory wait
  let launchWatch = null;       // the newest row while its first twenty seconds run
  let launchRunEnded = false;   // a run ended and the menu has not been visited since
  let launchFailed = false;     // the pending launch failed, so a retry is a new press

  function copyLaunchRows() {
    return launchRows.map((row) => ({ ...row }));
  }

  function pressLaunch() {
    launchWatch = null;
    launchPress = { at: clock(), again: launchRunEnded, choosingSince: null, choosingMs: 0 };
  }

  function forgetLaunch() {
    launchPress = null;
    launchWatch = null;
    launchFailed = false;
  }

  // Control is the loading picture lifting onto flight. The opening armory also lowers that
  // picture, mid-launch, with the mode still loading: that is not control. From there until the
  // armory closes the pilot is choosing, so that wait is kept beside the launch time.
  function noteLaunchControl(payload) {
    if (launchPress === null) return;
    const at = clock();
    if (payload?.mode !== 'flight') {
      if (payload?.mode === 'loading' && launchPress.choosingSince === null) launchPress.choosingSince = at;
      return;
    }
    const press = launchPress;
    launchPress = null;
    launchFailed = false;
    launchRunEnded = false;
    if (launchRows.length >= LAUNCH_ROW_LIMIT) return;
    const row = {
      door: state.run?.kind === 'survival' ? 'swarm' : 'adventure',
      again: press.again,
      pressToControlMs: Math.round(at - press.at),
      firstTwentyGapMs: null,
    };
    if (press.choosingMs > 0) row.choosingMs = Math.round(press.choosingMs);
    launchRows.push(row);
    launchWatch = { row, since: at, longest: null };
  }

  function noteArmoryClosed() {
    if (launchPress === null || launchPress.choosingSince === null) return;
    launchPress.choosingMs += clock() - launchPress.choosingSince;
    launchPress.choosingSince = null;
  }

  // Fed by the same presented-frame gaps the frame histogram takes, so a menu, a hidden page or
  // a paused picture is never read as a freeze. The frame that lifts the picture began under it and
  // is sampled afterwards with that earlier stamp: it is skipped, and no gap reaches back past
  // control, so the loading picture's last draw is never read as a freeze in flight.
  function noteLaunchFrame(at, gapMs) {
    const watch = launchWatch;
    if (watch === null || at <= watch.since) return;
    if (Number.isFinite(gapMs)) {
      const gap = Math.min(gapMs, at - watch.since);
      if (watch.longest === null || gap > watch.longest) watch.longest = gap;
    }
    if (at - watch.since < LAUNCH_WATCH_MS) return;
    watch.row.firstTwentyGapMs = watch.longest === null ? null : Math.round(watch.longest);
    launchWatch = null;
  }

  // subscribeBus() below is developer detail; these are what a packaged log is scored on.
  function subscribeLaunches() {
    if (!bus || typeof bus.on !== 'function') return;
    // Event names stay literal here: the event-surface census reads them from the call.
    const offs = [
      bus.on('game:new', pressLaunch),
      bus.on('game:startFailed', () => { launchFailed = true; }),
      bus.on('game:retryStart', () => { if (launchFailed) pressLaunch(); }),
      bus.on('ui:loadingHidden', noteLaunchControl),
      bus.on('run:draftResolved', noteArmoryClosed),
      bus.on('run:ended', () => { launchRunEnded = true; launchWatch = null; }),
      // A won course ends by a change of phase, with no run:ended, and Play again follows it.
      bus.on('run:transitioned', (payload) => { if (payload?.phase === 'victory') launchRunEnded = true; }),
      bus.on('game:load', forgetLaunch),
      bus.on('game:exitToMenu', () => { forgetLaunch(); launchRunEnded = false; }),
    ];
    for (const off of offs) if (typeof off === 'function') listeners.push(off);
  }

  function findRingMin() {
    let slot = 0;
    for (let i = 1; i < ringCount; i++) if (ringMs[i] < ringMs[slot]) slot = i;
    ringMinSlot = slot;
    ringMinMs = ringMs[slot];
  }

  function noteWorldPace(sample, wallMs) {
    const tick = sample.tick;
    if (sample.paceActive === false || !Number.isFinite(tick) || tick < paceLastTick) paceCount = 0;
    if (sample.paceActive === false || !Number.isFinite(tick)) return;
    paceLastTick = tick;
    const cutoff = wallMs - PACE_WINDOW_MS;
    while (paceCount > 1 && paceTimes[(paceFirst + 1) % PACE_SAMPLES] <= cutoff) {
      paceFirst = (paceFirst + 1) % PACE_SAMPLES;
      paceCount--;
    }
    if (paceCount && paceTimes[paceFirst] <= cutoff) {
      const ticksPerSecond = (tick - paceTicks[paceFirst]) * 1000 / (wallMs - paceTimes[paceFirst]);
      if (worstTicksPerSecond === null || ticksPerSecond < worstTicksPerSecond) worstTicksPerSecond = ticksPerSecond;
    }
    const last = (paceFirst + paceCount - 1 + PACE_SAMPLES) % PACE_SAMPLES;
    if (paceCount && wallMs - paceTimes[last] < PACE_SAMPLE_INTERVAL_MS) return;
    const slot = (paceFirst + paceCount) % PACE_SAMPLES;
    paceTimes[slot] = wallMs;
    paceTicks[slot] = tick;
    paceCount++;
  }

  function noteProofFrame(sample, wallNow) {
    if (sample.presentationEpoch !== proofEpoch) {
      proofEpoch = sample.presentationEpoch;
      paceCount = 0;
      lastPresentedAtMs = null;
    }
    if (sample.paceActive !== false && sample.framePresented !== false) {
      const at = sample.frameWallMs;
      if (!Number.isFinite(at)) {
        presentedFrameMs = sample.rawFrameDtMs;
        observeTiming(frameTiming, presentedFrameMs);
      } else {
        if (lastPresentedAtMs !== null) {
          presentedFrameMs = at - lastPresentedAtMs;
          observeTiming(frameTiming, presentedFrameMs);
        } else presentedFrameMs = null;
        lastPresentedAtMs = at;
      }
      noteLaunchFrame(Number.isFinite(at) ? at : wallNow, presentedFrameMs);
    }
    for (let i = 0; i < PROOF_LANES.length; i++) {
      const lane = PROOF_LANES[i];
      if (sample.framePresented !== false || lane === 'applyMs') observeTiming(laneTiming[i], sample[lane]);
    }
    if (Number.isFinite(sample.simStepP99Ms)) simStepP99Ms = sample.simStepP99Ms;
    if (Number.isFinite(sample.wakeLateP99Ms)) wakeLateP99Ms = sample.wakeLateP99Ms;
    if (Number.isFinite(sample.inputStampMs) && sample.inputStampMs !== lastInputStamp) {
      lastInputStamp = sample.inputStampMs;
      recorder.noteInputToPhoton(sample.inputToPhotonMs);
    }
    noteWorldPace(sample, Number.isFinite(sample.frameWallMs) ? sample.frameWallMs : wallNow);
  }

  function storeGpuSplit(slot, split) {
    for (let i = 0; i < GPU_LANES.length; i++) ringGpuLanes[i][slot] = split ? split[i] : -1;
  }

  function backfillGpuRows() {
    let waiting = 0;
    for (let i = 0; i < pendingGpuCount; i++) {
      const slot = pendingGpuSlots[i];
      const split = gpuSource.splitForSeq(ringGpuSeq[slot]);
      if (split) storeGpuSplit(slot, split);
      else pendingGpuSlots[waiting++] = slot;
    }
    pendingGpuCount = waiting;
  }

  function updateGpuSource() {
    const source = state.render?.gpuTimers ?? null;
    backfillGpuRows();
    if (source === gpuSource) return;
    if (gpuSource) retiredGpuSummary = gpuSource.getSplitSummary(retiredGpuSummary);
    // Outstanding sequences belong to the old GL context and must never match its replacement.
    pendingGpuCount = 0;
    gpuSource = source;
  }

  function recordGpuRow(slot, sample) {
    const presented = sample.framePresented !== false;
    ringDrawCalls[slot] = presented ? uint16Count(sample.drawCalls) : 0;
    ringTriangles[slot] = presented ? uint16Count(sample.trianglesK) : 0;
    ringPrograms[slot] = uint16Count(sample.programCount);
    const replaced = pendingGpuSlots.indexOf(slot);
    if (replaced >= 0 && replaced < pendingGpuCount) {
      pendingGpuSlots.copyWithin(replaced, replaced + 1, pendingGpuCount);
      pendingGpuCount--;
    }
    const displayFrameId = presented && gpuSource?.enabled
      ? state.perfRuntime?.readFrameIdentity?.(gpuOrigin)?.displayFrameId : 0;
    const seq = gpuSource?.submittedSeqForDisplayFrame(displayFrameId) ?? 0;
    ringGpuSeq[slot] = seq;
    const split = seq ? gpuSource.splitForSeq(seq) : null;
    storeGpuSplit(slot, split);
    if (!seq || split) return;
    if (pendingGpuCount === MAX_PENDING_GPU_ROWS) {
      pendingGpuSlots.copyWithin(0, 1);
      pendingGpuCount--;
    }
    pendingGpuSlots[pendingGpuCount++] = slot;
  }

  function noteLongGap(sample) {
    gap.bytes += gpuDelta[4];
    gap.links += gpuDelta[1];
    gap.stepMs = Math.max(gap.stepMs, sample.workerStepsMs || 0);
    gap.stallMs = Math.max(gap.stallMs, sample.stallMs || 0);
    if (sample.paceActive !== false && sample.framePresented === false) {
      gap.callbackMs += sample.callbackMs || 0;
      return;
    }
    if (presentedFrameMs >= LONG_GAP_MS && sample.paceActive !== false && longGaps.length < LONG_GAP_LIMIT) {
      const at = sample.frameWallMs;
      const link = submissionSource?.lastLinkAtMs ?? null;
      longGaps.push({
        at, ms: Math.round(presentedFrameMs), round: state.run?.wave ?? null, tick: sample.tick ?? null,
        uploadBytes: gap.bytes, links: gap.links,
        lastLink: submissionSource?.lastLink ?? null,
        lastLinkAgoMs: link === null || !Number.isFinite(at) ? null : Math.round(at - link),
        simStepMs: Math.round(gap.stepMs * 10) / 10, simStallMs: Math.round(gap.stallMs * 10) / 10,
        // What the page's own frames cost inside the gap. The frame that ends it is not in it.
        pageMs: Math.round(gap.callbackMs + lastCallbackMs),
      });
    }
    lastCallbackMs = sample.callbackMs || 0;
    gap.bytes = gap.links = gap.stepMs = gap.stallMs = gap.callbackMs = 0;
  }

  // Long-task entries arrive after the frame they delayed, so they are matched when the log is
  // written. A gap with a busy page names its script; one with an idle page waited on the graphics
  // driver, the browser or the machine.
  function describeLongGaps() {
    return longGaps.map(({ at, ...row }) => {
      let busyMs = 0, script = null, scriptMs = 0;
      for (const task of longTasks) {
        const overlap = Math.min(at, task.at + task.ms) - Math.max(at - row.ms, task.at);
        if (!(overlap > 0)) continue;
        if (task.script === undefined) busyMs += overlap;
        else if (task.scriptMs > scriptMs) { script = task.script; scriptMs = task.scriptMs; }
      }
      return { atMs: Math.round(at - ringStartedAtMs), ...row, busyMs: Math.round(busyMs), script, scriptMs: Math.round(scriptMs) };
    });
  }

  function noteLongTask(type, entry) {
    if (entry.duration < 50) return;
    if (longTasks.length === 128) longTasks.shift();
    const row = { at: entry.startTime, ms: entry.duration };
    if (type === 'long-animation-frame') {
      row.renderStartMs = entry.renderStart > 0 ? entry.renderStart - entry.startTime : null;
      row.layoutStartMs = entry.styleAndLayoutStart > 0 ? entry.styleAndLayoutStart - entry.startTime : null;
      row.script = null;
      row.scriptMs = 0;
      for (const script of entry.scripts || []) {
        if (script.duration <= row.scriptMs) continue;
        row.scriptMs = script.duration;
        row.script = safeString(`${script.invoker || ''} ${script.sourceFunctionName || ''} ${String(script.sourceURL || '').split(/[?#]/, 1)[0].split('/').pop()}`.trim());
      }
    }
    longTasks.push(row);
  }

  function noteRingFrame(sample, frameMs, wallNow) {
    ringFrames++;
    if (frameMs < 250) ringTotalMs += frameMs;
    else ringTotalMs += 250;
    if (frameMs < HITCH_RING_MIN_MS) {
      ringCtx.programDelta = 0; ringCtx.uploadEvents = 0; ringCtx.heapDropMB = 0;
      return;
    }
    ringOverFrames++;
    if (frameMs > ringWorstMs) ringWorstMs = frameMs;
    const cls = classifyRingFrame(sample, ringCtx);
    ringClassCounts[cls]++;
    ringCtx.programDelta = 0; ringCtx.uploadEvents = 0; ringCtx.heapDropMB = 0;
    let slot;
    if (ringCount < HITCH_RING_SIZE) slot = ringCount++;
    else if (frameMs > ringMinMs) slot = ringMinSlot;
    else return;
    ringMs[slot] = frameMs;
    ringCallbackMs[slot] = Number(sample.callbackMs) || 0;
    ringStallMs[slot] = Number(sample.stallMs) || 0;
    ringWallMs[slot] = wallNow - ringStartedAtMs;
    ringTick[slot] = Number.isFinite(sample.tick) && sample.tick > 0 ? sample.tick : 0;
    ringSteps[slot] = Math.min(255, Math.max(0, Number(sample.steps) || 0));
    ringClass[slot] = cls;
    for (let i = 0; i < gpuRows.length; i++) gpuRows[i][slot] = gpuDelta[i];
    ringAutosaveMs[slot] = ringCtx.autosaveMs;
    recordGpuRow(slot, sample);
    for (let i = 0; i < PROOF_LANES.length; i++) {
      const lane = PROOF_LANES[i];
      const value = sample.framePresented !== false || lane === 'applyMs' ? sample[lane] : null;
      ringLanes[i][slot] = Number.isFinite(value) ? value : NaN;
    }
    if (ringCount === HITCH_RING_SIZE) findRingMin();
  }

  function rankedHitches() {
    const order = [];
    for (let i = 0; i < ringCount; i++) order.push(i);
    return order.sort((a, b) => ringMs[b] - ringMs[a]);
  }

  function buildRingReport(reason) {
    state.render?.gpuTimers?.poll();
    updateGpuSource();
    const gpu = {
      status: gpuSource?.status ?? 'unavailable',
      vendorTier: state.render?.gpu?.tier ?? null,
      byMode: gpuSource?.getModeSummary?.() ?? null,
      passes: gpuSource ? gpuSource.getSplitSummary(retiredGpuSummary) : retiredGpuSummary,
    };
    const order = rankedHitches();
    const classes = {};
    for (let i = 0; i < HITCH_RING_CLASSES.length; i++) classes[HITCH_RING_CLASSES[i]] = ringClassCounts[i];
    const spans = bootLedger.spans();
    // Every load stage that gave up with work unfinished rides here, so the proof file a lead
    // reads after a boot names the stage the launch skipped instead of leaving a silent hole.
    const loadTimeouts = loadReport.timedOutStages.map((row) => ({ ...row }));
    const sessionSeconds = Math.round((clock() - ringStartedAtMs) / 100) / 10;
    const meanFps = ringTotalMs > 0 ? Math.round((ringFrames * 1000 / ringTotalMs) * 10) / 10 : 0;
    const worstMs = Math.round(ringWorstMs * 10) / 10;
    const writtenAtIso = new Date().toISOString();
    // Wave proof: the one record the lead-boot checklist reads (scripts/engine/read-proof.mjs).
    // Every build fills it from the one live frame sample; the frame-truth trace is dev-only detail.
    let drawMisses = null;
    const misses = state.render && state.render.drawMisses;
    if (misses && typeof misses === 'object') {
      drawMisses = { popIn: 0, lateFirstDraw: 0, disappeared: 0, lodJump: 0,
        overflow: 0, lateBuild: 0, lateCompile: 0, plumeFrames: 0, plumeWithoutHull: 0 };
      for (const key of Object.keys(drawMisses)) {
        const value = Number(misses[key]);
        if (Number.isFinite(value)) drawMisses[key] = Math.max(0, Math.trunc(value));
      }
      drawMisses.hiddenAgain = Number.isFinite(misses.hiddenAgain) ? Math.max(0, Math.trunc(misses.hiddenAgain)) : null;
    }
    const cpuLanes = {};
    for (let i = 0; i < PROOF_LANES.length; i++) {
      const timing = laneTiming[i];
      cpuLanes[PROOF_LANES[i]] = {
        p50: timingPercentile(timing, 0.50), p95: timingPercentile(timing, 0.95), max: timing.max,
      };
    }
    const video = state.settings?.video;
    const frameCap = state.render?.frameCap ?? video?.frameCap;
    return {
      schema: HITCH_RING_SCHEMA,
      sessionId: ringSessionId,
      startedAtIso: ringStartedIso,
      writtenAtIso,
      reason,
      sessionSeconds,
      frames: ringFrames,
      meanFps,
      framesOver25ms: ringOverFrames,
      worstMs,
      classCounts: classes,
      gpu,
      proof: {
        schema: WAVE_PROOF_SCHEMA,
        sessionId: ringSessionId,
        startedAtIso: ringStartedIso,
        writtenAtIso,
        reason,
        sessionSeconds,
        frames: ringFrames,
        meanFps,
        framesOver25ms: ringOverFrames,
        worstMs,
        presetId: video?.qualityPreset ?? null,
        frameCap: Number.isFinite(frameCap) ? frameCap : null,
        frameTime: {
          binWidthMs: frameTiming.binWidth,
          bins: Array.from(frameTiming.counts),
          p50Ms: timingPercentile(frameTiming, 0.50),
          p95Ms: timingPercentile(frameTiming, 0.95),
          p99Ms: timingPercentile(frameTiming, 0.99),
        },
        cpuLanes,
        processes: structuredClone(processes),
        memoryCheckpoints: memoryCheckpoints.slice(),
        longAnimationFrames: longTasks.filter(t => t.script !== undefined)
          .map(({ at, ...task }) => ({ ...task, atMs: Math.round(at - ringStartedAtMs) })),
        launches: copyLaunchRows(),
        gpu,
        worldPace: worstTicksPerSecond === null ? null : worstTicksPerSecond / 60,
        worldTicksPerSecond: worstTicksPerSecond,
        simStepP99Ms,
        wakeLateP99Ms,
        inputToPhotonP95Ms: timingPercentile(inputTiming, 0.95),
        autosaveMainMs,
        classCounts: { ...classes },
        drawMisses,
        drawEvents: state.render?.drawEvents?.slice() || [],
        lateLinks: state.render?.programCensus?.lateLinked?.() ?? [],
        longGaps: describeLongGaps(),
        flightGpu: state.render?.flightGpu ? { ...state.render.flightGpu } : null,
        bootSpans: spans,
        loadTimeouts,
      },
      // The page's launch-stage table: names and kinds become strings only here, at write time.
      boot: { spans, timedOutStages: loadTimeouts },
      worst: order.map((i) => {
        const row = {
          ms: Math.round(ringMs[i] * 10) / 10,
          callbackMs: Math.round(ringCallbackMs[i] * 10) / 10,
          stallMs: Math.round(ringStallMs[i] * 10) / 10,
          atMs: Math.round(ringWallMs[i]),
          tick: ringTick[i],
          steps: ringSteps[i],
          class: HITCH_RING_CLASSES[ringClass[i]],
          autosaveMainMs: ringAutosaveMs[i],
        };
        for (let lane = 0; lane < PROOF_LANES.length; lane++) {
          const value = ringLanes[lane][i];
          row[PROOF_LANES[lane]] = Number.isFinite(value) ? value : null;
        }
        for (let lane = 0; lane < GPU_LANES.length; lane++) row[GPU_LANES[lane]] = ringGpuLanes[lane][i];
        row.drawCalls = ringDrawCalls[i];
        row.triangles = ringTriangles[i];
        row.programs = ringPrograms[i];
        for (let j = 0; j < gpuFields.length; j++) row[gpuFields[j]] = gpuRows[j][i];
        return row;
      }),
    };
  }

  // localStorage has no prefix delete, so enumerate once and remove only the legacy ring keys.
  function sweepLegacyRingKeys() {
    if (ringLegacySwept) return;
    ringLegacySwept = true;
    const storage = win && win.localStorage;
    if (!storage) return;
    try {
      if (typeof storage.key !== 'function' || typeof storage.removeItem !== 'function') return;
      if (typeof storage.length !== 'number' || storage.length < 0) return;
      const stale = [];
      for (let i = 0; i < storage.length; i++) {
        let key = null;
        try { key = storage.key(i); } catch (_) { key = null; }
        if (typeof key === 'string' && key.startsWith(HITCH_RING_LEGACY_KEY_PREFIX)) stale.push(key);
      }
      for (const key of stale) {
        try { storage.removeItem(key); } catch (_) { /* gated */ }
      }
    } catch (_) { /* storage gated: nothing to sweep */ }
  }

  // Synchronous on purpose: beforeunload/hidden writers do not get to await IndexedDB.
  function writeRingReport(reason) {
    // A page hidden mid-boot has no frames in the ring yet but does have stage spans; its session
    // log must still carry the stage table, so only an empty ledger returns early.
    if (destroyed || (ringFrames === 0 && bootLedger.spans().length === 0)) return null;
    const report = buildRingReport(reason);
    const text = JSON.stringify(report);
    if (shell && typeof shell.saveHitchReport === 'function') {
      try { Promise.resolve(shell.saveHitchReport({ filename: `hitch-${ringSessionId}.json`, json: text })).catch(() => {}); } catch (_) { /* best effort */ }
    }
    if (win && win.localStorage) {
      sweepLegacyRingKeys();
      try {
        const indexKey = `${HITCH_RING_KEY_PREFIX}index`;
        let index = [];
        try { index = JSON.parse(win.localStorage.getItem(indexKey) || '[]'); } catch (_) { index = []; }
        if (!Array.isArray(index)) index = [];
        index = index.filter((id) => id !== ringSessionId);
        index.push(ringSessionId);
        while (index.length > HITCH_RING_SESSION_LIMIT) {
          try { win.localStorage.removeItem(`${HITCH_RING_KEY_PREFIX}${index.shift()}`); } catch (_) { /* gated */ }
        }
        win.localStorage.setItem(`${HITCH_RING_KEY_PREFIX}${ringSessionId}`, text);
        win.localStorage.setItem(indexKey, JSON.stringify(index));
      } catch (_) { /* storage full or gated: the shell copy stands */ }
    }
    return report;
  }

  function installRingWriters() {
    if (!win || typeof win.addEventListener !== 'function') return;
    const hidden = () => {
      if (win.document?.visibilityState !== 'hidden') return;
      writeRingReport('visibilitychange');
      recorder.interruptFlightTiming();
    };
    const unload = () => { writeRingReport('beforeunload'); };
    try {
      win.document?.addEventListener('visibilitychange', hidden);
      win.addEventListener('beforeunload', unload);
      win.addEventListener('pagehide', unload);
      listeners.push(() => win.document?.removeEventListener('visibilitychange', hidden));
      listeners.push(() => win.removeEventListener('beforeunload', unload));
      listeners.push(() => win.removeEventListener('pagehide', unload));
    } catch (_) { /* page lifecycle is best effort */ }
  }
  const observers = [];

  function pushCost(ms) {
    if (!Number.isFinite(ms) || ms < 0) return;
    if (costCount === COST_RING_SIZE) costTotal -= costValues[costHead];
    else costCount++;
    costValues[costHead] = ms;
    costTotal += ms;
    costHead = (costHead + 1) % COST_RING_SIZE;
    lastCostMs = ms;
    if (ms > costMax) costMax = ms;
  }

  function costReport() {
    const values = [];
    const start = (costHead - costCount + COST_RING_SIZE) % COST_RING_SIZE;
    for (let i = 0; i < costCount; i++) values.push(costValues[(start + i) % COST_RING_SIZE]);
    values.sort((a, b) => a - b);
    const p95 = percentile(values, 0.95);
    return {
      framesMeasured: costCount,
      meanMs: costCount ? costTotal / costCount : 0,
      p50Ms: percentile(values, 0.5),
      p95Ms: p95,
      maxMs: costMax,
      lastMs: lastCostMs,
      budgetMs: 0.1,
      withinBudget: costCount ? p95 < 0.1 : null,
    };
  }

  function noteLifecycle(spawn, count) {
    const second = Math.floor(clock() / 1000);
    if (spawn) {
      if (spawnSecond !== second) { spawnLastCompleted = spawnSecond < 0 ? 0 : spawnCount; spawnSecond = second; spawnCount = 0; }
      spawnCount += count;
    } else {
      if (killSecond !== second) { killLastCompleted = killSecond < 0 ? 0 : killCount; killSecond = second; killCount = 0; }
      killCount += count;
    }
  }

  function rollRateCounters(now) {
    const second = Math.floor(now / 1000);
    if (spawnSecond >= 0 && second !== spawnSecond) {
      spawnLastCompleted = second === spawnSecond + 1 ? spawnCount : 0;
      spawnCount = 0;
      spawnSecond = second;
    }
    if (killSecond >= 0 && second !== killSecond) {
      killLastCompleted = second === killSecond + 1 ? killCount : 0;
      killCount = 0;
      killSecond = second;
    }
  }

  function scanShipCount(now) {
    shipCountLastScanAtMs = now;
    let count = 0;
    if (state.entities && typeof state.entities.values === 'function') {
      for (const entity of state.entities.values()) {
        if (entity && entity.type === 'ship' && entity.alive !== false) count++;
      }
    } else if (Array.isArray(state.entityList)) {
      for (const entity of state.entityList) {
        if (entity && entity.type === 'ship' && entity.alive !== false) count++;
      }
    }
    shipCountEstimate = count;
  }

  function noteShipDelta(payload, sign) {
    const receipts = Array.isArray(payload?.receipts) ? payload.receipts : null;
    if (!receipts) return;
    for (const receipt of receipts) {
      if (receipt && receipt.type === 'ship') shipCountEstimate = Math.max(0, shipCountEstimate + sign);
    }
  }

  function subscribeBus() {
    if (!bus || typeof bus.on !== 'function') return;
    const onSpawn = (payload) => {
      noteLifecycle(true, Number.isFinite(payload?.count) ? payload.count : 1);
      noteShipDelta(payload, +1);
    };
    const onKill = (payload) => {
      noteLifecycle(false, Number.isFinite(payload?.count) ? payload.count : 1);
      noteShipDelta(payload, -1);
    };
    try {
      const offSpawn = bus.on('entity:spawnedBatch', onSpawn);
      const offKill = bus.on('entity:destroyedBatch', onKill);
      if (typeof offSpawn === 'function') listeners.push(offSpawn);
      if (typeof offKill === 'function') listeners.push(offKill);
    } catch (_) { /* lifecycle rates are optional evidence */ }
  }

  function installObservers() {
    if (!win || typeof win.addEventListener !== 'function') return;
    observeLongTasks();
    if (!frameTruth) return;
    const visibility = () => frameTruth.noteEvent('visibility', { state: win.document?.visibilityState || null });
    const focus = () => frameTruth.noteEvent('focus', { focused: true });
    const blur = () => frameTruth.noteEvent('focus', { focused: false });
    try {
      win.document?.addEventListener('visibilitychange', visibility);
      win.addEventListener('focus', focus);
      win.addEventListener('blur', blur);
      listeners.push(() => win.document?.removeEventListener('visibilitychange', visibility));
      listeners.push(() => win.removeEventListener('focus', focus));
      listeners.push(() => win.removeEventListener('blur', blur));
    } catch (_) { /* page lifecycle notes are optional */ }
  }

  function observeLongTasks() {
    if (typeof win.PerformanceObserver === 'function') {
      const supported = Array.isArray(win.PerformanceObserver.supportedEntryTypes)
        ? win.PerformanceObserver.supportedEntryTypes : [];
      for (const type of ['longtask', 'long-animation-frame', 'gc']) {
        if (!supported.includes(type)) continue;
        try {
          const observer = new win.PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              if (type !== 'gc') noteLongTask(type, entry);
              if (!frameTruth) continue;
              const eventWallMs = Number.isFinite(entry.startTime)
                ? entry.startTime - frameTruth.startedAtMs : null;
              frameTruth.noteEvent(type, sanitizeDetail(type, {
                wallMs: eventWallMs,
                wallEpochMs: Number.isFinite(eventWallMs) ? frameTruth.startedAtEpochMs + eventWallMs : null,
                name: entry.name,
                startMs: entry.startTime,
                durationMs: entry.duration,
                blockingDurationMs: entry.blockingDuration,
                scripts: entry.scripts,
              }));
            }
          });
          observer.observe({ type, buffered: true });
          observers.push(observer);
        } catch (_) { /* some builds list a type but reject buffered observation */ }
      }
    }
  }

  function noteTelemetry(kind, detail) {
    if (!kind) return;
    if (kind === 'packageUploadCommit' || kind === 'gpuTextureUpload') ringUploadEvents++;
    if (kind === 'autosaveMain' && Number.isFinite(detail?.durationMs) && detail.durationMs >= 0) {
      pendingAutosaveMs += detail.durationMs;
      autosaveMainMs = Math.max(autosaveMainMs, pendingAutosaveMs);
    }
    if (!frameTruth) return;
    const clean = sanitizeDetail(kind, detail);
    if (clean && Number.isFinite(clean.telemetryPerformanceMs)) {
      // Boot-time producers can emit before the loop mints frame truth. Both clocks share
      // performance.now()'s origin, so the event keeps its real (often negative) position
      // instead of falsely clustering at the recorder's birth.
      clean.wallMs = clean.telemetryPerformanceMs - frameTruth.startedAtMs;
      clean.wallEpochMs = frameTruth.startedAtEpochMs + clean.wallMs;
    }
    frameTruth.noteEvent(kind, clean);
  }

  function pollHostMemory(now) {
    if (!shell || typeof shell.perfMetrics !== 'function') return;
    if (hostMemoryPollPending || now - hostMemoryLastPollAtMs < HOST_MEMORY_POLL_MS) return;
    hostMemoryLastPollAtMs = now;
    hostMemoryPollPending = true;
    Promise.resolve()
      .then(() => shell.perfMetrics())
      .then((rows) => {
        if (Array.isArray(rows)) {
          const current = Object.create(null);
          let total = 0;
          for (const row of rows) {
            if (!Number.isFinite(row?.workingSetKiB)) continue;
            const type = row.type || 'Other';
            const mib = row.workingSetKiB / 1024;
            total += mib;
            current[type] = (current[type] || 0) + mib;
            processes[type] ??= { currentMiB: 0, peakMiB: 0 };
          }
          for (const [type, stats] of Object.entries(processes)) {
            stats.currentMiB = current[type] || 0;
            stats.peakMiB = Math.max(stats.peakMiB, stats.currentMiB);
          }
          if (total > 0) hostMemoryMB = total;
        }
      })
      .catch(() => {})
      .finally(() => { hostMemoryPollPending = false; });
  }

  function noteMemory(sample, now) {
    pollHostMemory(now);
    if (Number.isFinite(sample.workerHeapMiB)) workerHeapMiB = sample.workerHeapMiB;
    const mode = state.mode, door = state.run?.kind, docked = !!state.ui?.docked;
    const last = memoryCheckpoints.at(-1);
    if (last && last.mode === mode && last.door === door && last.docked === docked) return;
    const info = state.render?.diagnostics?.info;
    if (memoryCheckpoints.length === 32) memoryCheckpoints.shift();
    // Sampled counters only. Do not force a GC, re-enumerate textures or wait
    // for IPC on a door transition. Missing platform data stays missing.
    memoryCheckpoints.push({
      atMs: Math.round(now - ringStartedAtMs), mode, door, docked,
      mainHeapMiB: ringLastHeapMB >= 0 ? ringLastHeapMB : null, workerHeapMiB,
      rendererRssMiB: processes['Tab']?.currentMiB ?? processes.Renderer?.currentMiB ?? null,
      gpuRssMiB: processes.GPU?.currentMiB ?? null,
      geometries: info?.memory?.geometries ?? null, textures: info?.memory?.textures ?? null,
      programs: sample.programCount ?? null,
    });
  }

  async function writeReport(filename, text, meta) {
    if (shell && typeof shell.saveHitchReport === 'function') {
      const result = await shell.saveHitchReport({ filename, json: text });
      if (result && result.ok) return { ...result, backend: 'electron' };
      return { ok: false, backend: 'electron', error: safeString(result && result.error) || 'shell write failed' };
    }
    if (!win) return { ok: false, backend: 'none', error: 'no browser window or Electron shell' };
    return storeBrowserReport(win, { id: filename, text, capturedAtIso: meta.capturedAtIso, reason: meta.reason, bytes: text.length });
  }

  // Development detail from the same sample: crowd rates, host memory and the recorder's own cost
  // ride into the frame-truth trace row, and a 750 ms frame arms the full report.
  function noteFrameDetail(sample, hitchMs, started, enteredAt) {
    rollRateCounters(started);
    if (!(shell && typeof shell.perfMetrics === 'function') && Number.isFinite(sample.heapMB)) {
      hostMemoryMB = sample.heapMB;
    } else if (!(hostMemoryMB > 0) && Number.isFinite(sample.heapMB)) {
      hostMemoryMB = sample.heapMB;
    }
    sample.spawnsPerSec = Math.max(spawnCount, spawnLastCompleted);
    sample.killsPerSec = Math.max(killCount, killLastCompleted);
    sample.hostMemoryMB = hostMemoryMB;
    sample.entityCount = state.entities && typeof state.entities.size === 'number'
      ? state.entities.size
      : (Array.isArray(state.entityList) ? state.entityList.length : 0);
    if (started - shipCountLastScanAtMs >= 1000) scanShipCount(started);
    sample.shipCount = shipCountEstimate;
    sample.recorderCostMs = lastCostMs;
    frameTruth.ingestFrame(sample);
    if (hitchMs >= HITCH_TRIGGER_MS && started - lastAutoSaveAtMs >= HITCH_AUTOSAVE_RATE_LIMIT_MS) {
      lastAutoSaveAtMs = started;
      // Let this callback finish ingesting the hitch frame before the rare export copies the ring.
      setTimeout(() => { void recorder.capture('auto-frame-over-750ms', { frameMs: hitchMs, wallMs: sample.wallMs }); }, 0);
    }
    pushCost(clock() - enteredAt);
  }

  // Ring-fed dev detail: copy each published row into the one reusable scratch sample (no
  // per-frame object) and run the same detail path the direct feed used. Provenance strings
  // ride the ring as last-changed metadata; the numeric pose rides playerX/Z/VX/VZ columns.
  const detailScratch = {};
  const detailPlayerRow = { pos: { x: 0, z: 0 }, vx: 0, vz: 0 };
  let frameRingCursor = 0;
  function pumpFrameRing(ring) {
    frameRingCursor = ring.readSince(frameRingCursor, (_ring, index) => {
      const columns = _ring.columns;
      const sample = detailScratch;
      for (let i = 0; i < RING_DETAIL_FIELDS.length; i++) {
        const field = RING_DETAIL_FIELDS[i];
        sample[field] = columns[field][index];
      }
      sample.rawFrameDtMs = columns.rawDtMs[index];
      sample.framePresented = columns.presented[index] === 1;
      sample.docked = columns.docked[index] === 1;
      sample.paceActive = columns.live[index] === 1;
      detailPlayerRow.pos.x = columns.playerX[index];
      detailPlayerRow.pos.z = columns.playerZ[index];
      detailPlayerRow.vx = columns.playerVX[index];
      detailPlayerRow.vz = columns.playerVZ[index];
      sample.playerRow = detailPlayerRow;
      sample.poseSource = _ring.poseSourceName || null;
      sample.lane = _ring.laneName || null;
      sample.transport = _ring.transportName || null;
      sample.sector = _ring.sectorName || null;
      const hitchMs = Math.max(
        Number.isFinite(sample.rawFrameDtMs) ? sample.rawFrameDtMs : 0,
        Number.isFinite(sample.callbackMs) ? sample.callbackMs : 0,
      );
      noteFrameDetail(sample, hitchMs, columns.wallMs[index], clock());
    }).cursor;
  }

  const recorder = {
    __spacefaceHitchRecorderV1: true,
    triggerMs: HITCH_TRIGGER_MS,
    autoSaveRateLimitMs: HITCH_AUTOSAVE_RATE_LIMIT_MS,

    noteInputToPhoton(ms) {
      observeTiming(inputTiming, ms);
    },

    // Re-point the dev detail feed at a replacement host's ring (runner recovery mints a new
    // ring while this recorder singleton survives). Without this the trace would starve:
    // observeFrame skips the direct feed whenever a ring is attached, and the old ring is dead.
    setFrameRing(ring) {
      if (destroyed) return;
      if (unsubscribeFrameRing) {
        try { unsubscribeFrameRing(); } catch (_) { /* replacement is best effort */ }
        unsubscribeFrameRing = null;
      }
      frameSampleRing = ring || null;
      if (frameTruth && frameSampleRing && typeof frameSampleRing.subscribe === 'function'
        && typeof frameSampleRing.readSince === 'function') {
        frameRingCursor = Number.isFinite(frameSampleRing.seq) ? frameSampleRing.seq : 0;
        unsubscribeFrameRing = frameSampleRing.subscribe(() => pumpFrameRing(frameSampleRing));
      }
    },

    // Diagnostic hotkeys arrive through the input owner (presentationRunner dispatches
    // inputCapture shortcut presses here); the recorder owns no key listener of its own.
    onDiagnosticKey(event) {
      if (!event || !event.ctrlKey || !event.shiftKey || event.altKey) return false;
      const key = typeof event.key === 'string' ? event.key.toLowerCase() : '';
      if (key !== 'h') return false;
      event.preventDefault?.();
      void recorder.capture('manual-hotkey');
      return true;
    },

    interruptFlightTiming() {
      lastPresentedAtMs = null;
      paceCount = 0;
    },

    // The one per-frame entry. `frameAt` is the frame's wall stamp on the caller's clock. A player
    // bundle reads the sample into the ring and the proof and writes nothing back into it; a dev
    // build also times this ingest on the recorder's own clock for the trace's cost column.
    observeFrame(sample, frameAt) {
      if (destroyed || !sample) return;
      const enteredAt = frameTruth ? clock() : 0;
      const started = Number.isFinite(frameAt) ? frameAt : clock();
      const programs = Number.isFinite(sample.programCount) ? sample.programCount : 0;
      const submissions = state.render?.flightGpu;
      if (submissionSource !== submissions) {
        submissionSource = submissions;
        gpuLast.fill(0);
      }
      for (let i = 0; i < gpuFields.length; i++) {
        const total = submissions?.[gpuFields[i]] || 0;
        gpuDelta[i] = total - gpuLast[i];
        gpuLast[i] = total;
      }
      if (submissions) {
        ringCtx.programDelta = gpuDelta[0] + gpuDelta[1];
        if (frameTruth && gpuDelta[1]) frameTruth.noteEvent('shaderProgramLink', { count: gpuDelta[1], total: programs });
      } else if (lastProgramCount >= 0 && programs > lastProgramCount) {
        ringCtx.programDelta = programs - lastProgramCount;
        if (frameTruth) frameTruth.noteEvent('shaderProgramLink', { count: programs - lastProgramCount, total: programs });
      }
      if (programs > 0 || lastProgramCount < 0) lastProgramCount = programs;
      if (Number.isFinite(sample.heapMB)) {
        if (ringLastHeapMB >= 0) ringCtx.heapDropMB = Math.max(0, ringLastHeapMB - sample.heapMB);
        ringLastHeapMB = sample.heapMB;
      }
      ringCtx.uploadEvents = ringUploadEvents + gpuDelta[2] + gpuDelta[3];
      ringUploadEvents = 0;
      ringCtx.autosaveMs = pendingAutosaveMs;
      pendingAutosaveMs = 0;

      const hitchMs = Math.max(
        Number.isFinite(sample.rawFrameDtMs) ? sample.rawFrameDtMs : 0,
        Number.isFinite(sample.callbackMs) ? sample.callbackMs : 0,
      );
      updateGpuSource();
      noteMemory(sample, started);
      noteRingFrame(sample, hitchMs, started);
      noteProofFrame(sample, started);
      noteLongGap(sample);
      // With a host ring the trace feed runs from ring rows (pumpFrameRing); without one —
      // direct callers and tests minting the recorder by hand — this sample feeds it as before.
      if (frameTruth && !frameSampleRing) noteFrameDetail(sample, hitchMs, started, enteredAt);
    },

    writeRing(reason = 'manual') { return writeRingReport(reason); },
    ringReport(reason = 'read') { return buildRingReport(reason); },
    // The launch rows so far, as copies.
    launches() { return copyLaunchRows(); },
    // Read the live proof ledger without polling the GPU or assembling a trace.
    readHitches() {
      const worst = rankedHitches().slice(0, 10).map(i => ({
        ms: ringMs[i], class: HITCH_RING_CLASSES[ringClass[i]], tick: ringTick[i],
      }));
      return { frameMs: presentedFrameMs, simStepP99Ms, worst };
    },

    async capture(reason = 'manual', trigger = null) {
      if (!frameTruth) return { ok: false, skipped: 'no frame-truth trace in this build' };
      if (captureInFlight) return captureInFlight;
      const startedAt = clock();
      if (reason === 'manual-hotkey') {
        if (startedAt - lastManualSaveAtMs < 1000) return { ok: false, skipped: 'manual-rate-limit' };
        lastManualSaveAtMs = startedAt;
      }
      const capturedAt = new Date();
      const filename = reportFilename(capturedAt);
      captureInFlight = (async () => {
        try {
          const extra = {
            hitch: {
              schema: HITCH_REPORT_SCHEMA,
              reason,
              trigger,
              capturedAtIso: capturedAt.toISOString(),
              cost: costReport(),
            },
          };
          const frameTrace = frameTruth.exportJSON({ download: false, extra });
          const report = {
            schema: HITCH_REPORT_SCHEMA,
            capturedAtIso: capturedAt.toISOString(),
            reason,
            trigger,
            filename,
            recorderCost: costReport(),
            frameTruth: frameTrace,
          };
          const text = JSON.stringify(report);
          const result = await writeReport(filename, text, report);
          captureCount++;
          lastSaveResult = { ...result, filename, capturedAtIso: report.capturedAtIso, reason };
          if (result && result.ok) {
            frameTruth.noteEvent('hitchReportSaved', {
              reason, filename, backend: result.backend || null, bytes: result.bytes || text.length,
            });
            if (hitchToastsWanted() && bus && typeof bus.emit === 'function') {
              bus.emit('toast', { text: 'Hitch recorded', kind: 'good', ttl: 2.2 });
            }
          } else if (hitchToastsWanted() && bus && typeof bus.emit === 'function') {
            bus.emit('toast', { text: 'Hitch record failed', kind: 'warn', ttl: 3.2 });
          }
          return lastSaveResult;
        } catch (error) {
          lastSaveResult = { ok: false, filename, error: String(error && error.message || error).slice(0, 240) };
          if (hitchToastsWanted() && bus && typeof bus.emit === 'function') {
            bus.emit('toast', { text: 'Hitch record failed', kind: 'warn', ttl: 3.2 });
          }
          return lastSaveResult;
        } finally {
          captureInFlight = null;
        }
      })();
      return captureInFlight;
    },

    async hitchReports() {
      if (shell && typeof shell.listHitchReports === 'function') {
        try {
          const rows = await shell.listHitchReports();
          if (Array.isArray(rows)) return rows;
        } catch (_) { /* fall through to browser storage */ }
      }
      return win ? listBrowserReports(win) : [];
    },

    stats() {
      return {
        cost: costReport(),
        captureCount,
        lastSaveResult,
        ring: { frames: ringFrames, held: ringCount, over25ms: ringOverFrames, worstMs: ringWorstMs },
        autoSaveArmed: Number.isFinite(lastAutoSaveAtMs),
        hostMemoryMB,
      };
    },

    destroy() {
      destroyed = true;
      forgetLaunch();
      for (const off of listeners.splice(0)) {
        try { off(); } catch (_) { /* teardown best effort */ }
      }
      for (const observer of observers.splice(0)) {
        try { observer.disconnect(); } catch (_) { /* already stopped */ }
      }
      setHitchTelemetrySink(null);
    },
  };

  if (frameTruth) subscribeBus();
  subscribeLaunches();
  if (frameTruth && frameSampleRing && typeof frameSampleRing.subscribe === 'function'
    && typeof frameSampleRing.readSince === 'function') {
    frameRingCursor = Number.isFinite(frameSampleRing.seq) ? frameSampleRing.seq : 0;
    unsubscribeFrameRing = frameSampleRing.subscribe(() => pumpFrameRing(frameSampleRing));
    listeners.push(() => unsubscribeFrameRing?.());
  }
  installObservers();
  installRingWriters();
  setHitchTelemetrySink(noteTelemetry);

  // Console and probe handles exist in development and automation launches only (the build's dev
  // flag). A player bundle publishes no window.SF and no __SF_HITCH_RECORDER__; the shell's
  // saved ring file and the F3 readout are its report surfaces.
  if (win && dev) {
    win.__SF_HITCH_RECORDER__ = recorder;
    win.SF = Object.assign(win.SF || {}, {
      hitchReportNow: (reason = 'manual-console') => recorder.capture(reason),
      hitchReports: () => recorder.hitchReports(),
      hitchRecorderStats: () => recorder.stats(),
      hitchRing: () => buildRingReport('console'),
    });
  }
  state.hitchRecorder = recorder;
  return recorder;
}
