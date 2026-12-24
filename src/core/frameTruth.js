// E10 — Frame-truth trace: the development detail of the one frame recorder. presentationRunner
// builds one sample per presented frame and hands it to the hitch recorder, which feeds this
// trace from that same sample (ingestFrame is never called from the frame loop directly). This
// module owns NOTHING authoritative: it records the existing probes (frame timings, sim-lane
// reply work, the snapshot fence's presented clock, the presented player pose) in preallocated
// typed rings so a dev session can answer "where did the frame go, and what did the ship do".
// The per-frame path reuses one value object; only trace export and rare timeline events allocate.
//
// Player bundles (__SPACEFACE_DEV__ = false) get no trace at all: ensureFrameTruth returns null,
// so there are no rings, no hotkeys, no window hook, and nothing is stored on state (the sim
// lane's per-reply noteWorkerReply hook skips too).

import { CREDITS } from '../data/credits.js';
import { wallNowMs as nowMs } from './wallNow.js';

const RING_FRAMES = 1800;          // ~30 s at 60 Hz
const RING_REPLIES = 2048;         // 2–10 Hz replies → 3–6 minutes of arrivals
const TIMELINE_EVENTS_MAX = 64;
const APP_VERSION = typeof CREDITS?.version === 'string' ? CREDITS.version : null;

const FRAME_FIELDS = Object.freeze([
  'wallMs',          // ms since recorder start (monotonic)
  'wallEpochMs',     // Date.now()-correlated wall clock for log correlation
  'frameDtMs',       // rAF delta, clamped by the loop (0.25 s)
  'rawFrameDtMs',    // rAF delta BEFORE the loop's 0.25 s clamp — FPS/hitch truth
  'callbackMs',      // whole rAF callback JS time
  'presentMs',       // registry.renderUpdate (render JS) time
  'renderMs',        // render lane inside presentation
  'renderPrepareMs', // MEASURE-SPLIT-1 fix 3: prepare (scene/entity sync before draw)
  'renderDrawMs',    // MEASURE-SPLIT-1 fix 3: draw (renderer.render / bloom render)
  'renderPostMs',    // MEASURE-SPLIT-1 fix 3: post chain inside draw
  'uiMs',            // UI lane inside presentation
  'vfxMs',           // VFX lane inside presentation
  'feelMs',          // feel/camera lane inside presentation
  'steps',           // sim steps this frame
  'simTimeS',        // authoritative sim time at present
  'tick',            // authoritative tick at present
  'replyAgeMs',      // wall age of the newest applied worker reply (99999 = none yet)
  'workerWorkMs',    // newest reply's authoritative step cost
  'workerStepsMs',
  'workerPackMs',
  'applyMs',         // main-thread drain, including ring-only turns and shared table reads
  'playoutDelayMs',  // presented clock behind the wall-paced sim moment (fence)
  'extrapolateMs',   // presented clock past the wall-paced sim moment (fence)
  'bufferDepthPacks',// bracket depth: commits between the presented bracket and the newest
  'playbackRate',    // measured sim-seconds per TIME-SCALED presented second (not wall)
  'timeScale',       // game time scale at present
  'poseEpoch',       // fence pose epoch of the presented sample
  'presentedTimeS',  // fence presented sim clock (s); 0 before the first presented sample
  'playerX',         // presented-or-mirrored player pose
  'playerZ',
  'playerSpeed',     // authoritative body speed (wu/s)
  'presentedSpeed',  // measured presented-pose speed (wu/s)
  'poseJumpWu',      // per-frame presented pose delta (0 when the pose repeats)
  'jumpBarWu',       // 2 * bodySpeed * playbackRate * timeScale * clampedDt — presented-rate bar
  'jumpRatio',       // poseJumpWu / jumpBarWu
  'heldPoseFrames',  // consecutive repeat-pose frames while moving and unpaused (1 during a streak)
  'heldMs',          // wall duration of the current held streak (a 2.6 s callback is 2600 ms)
  'drawCalls',
  'trianglesK',
  'entityCount',
  'shipCount',
  'spawnsPerSec',
  'killsPerSec',
  'programCount',
  'heapMB',
  'hostMemoryMB',
  'recorderCostMs',
  'allocBytesPerSec',
  'popIn',           // cumulative picture discontinuities, same source as the player hitch ring
  'lateFirstDraw',
  'disappeared',
  'lodJump',
  'hiddenAgain',     // cumulative non-deliberate visible-to-hidden transitions
  'poseSourceCode',  // 1 mirrored / 2 presented (legend in the export)
  'laneCode',        // 1 main / 2 worker
  'transportCode',   // 1 main / 2 worker-local / 3 worker-pump
  'sectorCode',      // FNV-1a of the sector id; `sectorLegend` maps it back
]);

const REPLY_FIELDS = Object.freeze([
  'wallMs', 'workMs', 'stepsMs', 'packMs', 'steps', 'journalRecords', 'events',
  'stallMs',
]);

const HELD_SPEED = 5;              // wu/s — below this a still pose is not a freeze
const WORKER_REPLY_GAP_EVENT_MS = 250; // a gap this long is hitch evidence, not ordinary cadence
const HELD_EPSILON_WU = 0.001;

function percentile(sorted, q) {
  if (!sorted.length) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[index];
}

// Per-frame provenance columns are numeric so they ride the preallocated rings. The export
// carries these legends; a string column per frame would allocate on every presented frame.
export const POSE_SOURCE_CODES = Object.freeze({ mirrored: 1, presented: 2 });
export const LANE_CODES = Object.freeze({ main: 1, worker: 2 });
export const TRANSPORT_CODES = Object.freeze({ main: 1, 'worker-local': 2, 'worker-pump': 3 });

function codeFor(table, value) {
  return typeof value === 'string' && Object.hasOwn(table, value) ? table[value] : 0;
}

export function hashSectorCode(value) {
  if (typeof value !== 'string' || value === '') return 0;
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  }
  return hash >>> 0 || 1;
}

function makeRing(size, fields) {
  const columns = {};
  for (const field of fields) columns[field] = new Float64Array(size);
  return { size, fields, columns, write: 0, count: 0 };
}

function ringPush(ring, values) {
  const index = ring.write;
  for (const field of ring.fields) {
    const value = values[field];
    ring.columns[field][index] = Number.isFinite(value) ? value : 0;
  }
  ring.write = (index + 1) % ring.size;
  if (ring.count < ring.size) ring.count++;
}

function ringToArray(ring, field, from = 0) {
  const out = new Array(ring.count);
  const start = (ring.write - ring.count + ring.size) % ring.size;
  for (let i = 0; i < ring.count; i++) out[i] = ring.columns[field][(start + i) % ring.size];
  return from > 0 && out.length > from ? out.slice(out.length - from) : out;
}

function ringStats(ring, field, window = Infinity) {
  const values = ringToArray(ring, field, window);
  if (!values.length) return { n: 0, p50: 0, p95: 0, max: 0, mean: 0 };
  const sorted = values.slice().sort((a, b) => a - b);
  let total = 0;
  for (const value of values) total += value;
  return {
    n: values.length,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    max: sorted[sorted.length - 1],
    mean: total / values.length,
  };
}

function download(name, text) {
  if (typeof document === 'undefined' || typeof URL?.createObjectURL !== 'function') return false;
  try {
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return true;
  } catch (_) {
    return false;
  }
}

function readLocation() {
  try {
    if (typeof globalThis.location === 'undefined') return null;
    return {
      href: typeof globalThis.location.href === 'string' ? globalThis.location.href : null,
      search: typeof globalThis.location.search === 'string' ? globalThis.location.search : null,
    };
  } catch (_) {
    return null;
  }
}

// Export-only: the settings facts a performance trace needs to be reproducible. Never
// serialize the whole settings tree (it carries unrelated preferences).
function readSettingsSummary(state) {
  if (!state || typeof state !== 'object') return null;
  const video = state.settings && state.settings.video ? state.settings.video : null;
  const accessibility = state.settings && state.settings.accessibility
    ? state.settings.accessibility : null;
  return {
    graphicsPreset: typeof state.settings?.graphicsPreset === 'string'
      ? state.settings.graphicsPreset : null,
    quality: video && typeof video.quality === 'string' ? video.quality : null,
    motionReduce: video ? video.motionReduce === true : null,
    flashReduce: accessibility ? accessibility.flashReduce === true : null,
    reducedMotion: accessibility ? accessibility.reducedMotion === true : null,
  };
}

/**
 * Parse the presentation-side completed-pack gap harness:
 *   ?simGap=<ms>[@<atMs>[@<periodMs>]]
 * The gate withholds COMPLETED PACKS from the fence for <ms> of wall time, starting at
 * <atMs> (default 2000 ms after the runner starts) and optionally repeating every
 * <periodMs>. It is independent of the worker's step budget: the worker keeps simulating and
 * completing ticks; presentation simply does not consume them until the hold ends. That is
 * the honest reproduction of a 400 ms gap in the pack stream — the thing the playout buffer
 * exists to hide. Test/diagnostic only; absent = no gate.
 */
export function resolveSimGapSchedule(search) {
  let params = null;
  try {
    params = new URLSearchParams(search || '');
  } catch (_) {
    return null;
  }
  const raw = params.get('simGap');
  if (raw == null || raw === '') return null;
  const [msRaw, atRaw, periodRaw] = raw.split('@');
  const ms = Number(msRaw);
  if (!Number.isFinite(ms) || ms <= 0 || ms > 5000) {
    return { ms: 0, atMs: 0, periodMs: 0, raw, warning: `simGap='${raw}' ignored (ms must be 1..5000)` };
  }
  const at = atRaw == null ? 2000 : Number(atRaw);
  const period = periodRaw == null ? 0 : Number(periodRaw);
  return {
    ms,
    atMs: Number.isFinite(at) && at >= 0 ? at : 2000,
    periodMs: Number.isFinite(period) && period > 0 ? period : 0,
    raw,
    warning: null,
  };
}

/** The wall-clock gate for one parsed simGap schedule. */
export function createSimGapGate(schedule, startMs = nowMs()) {
  const ms = schedule && Number.isFinite(schedule.ms) ? schedule.ms : 0;
  const period = schedule && Number.isFinite(schedule.periodMs) ? schedule.periodMs : 0;
  let nextAtMs = startMs + (schedule && Number.isFinite(schedule.atMs) ? schedule.atMs : 0);
  let holdUntilMs = -Infinity;
  let heldFrames = 0;
  let applications = 0;
  let holding = false;
  return {
    get ms() { return ms; },
    get heldFrames() { return heldFrames; },
    get applications() { return applications; },
    get holding() { return holding; },
    /** True while completed packs must be withheld. Call once per presented frame. */
    shouldHold(now) {
      const at = Number.isFinite(now) ? now : 0;
      if (ms > 0 && at >= nextAtMs) {
        holdUntilMs = at + ms;
        applications++;
        nextAtMs = period > 0 ? nextAtMs + period : Infinity;
      }
      holding = ms > 0 && at < holdUntilMs;
      if (holding) heldFrames++;
      return holding;
    },
  };
}

/**
 * The development frame-truth trace for this state, or null in a player bundle. It is detail fed
 * by the hitch recorder from the one per-frame sample; callers never feed it directly.
 */
export function ensureFrameTruth(state) {
  if (state && state.frameTruth && state.frameTruth.__frameTruthV1) return state.frameTruth;
  if (!(typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__)) return null;
  if (!state || typeof state !== 'object') throw new TypeError('ensureFrameTruth requires state');
  // The native two-minute capture needs the whole window at 60 Hz, plus headroom
  // for boot samples and the delay between the last submission and collection.
  const longFlightCadence = new URLSearchParams(globalThis.location?.search).get('flightCadence') === '120';
  const frameLimit = longFlightCadence ? 8192 : RING_FRAMES;
  const replyLimit = longFlightCadence ? 8192 : RING_REPLIES;

  const recorder = {
    __frameTruthV1: true,
    startedAtMs: nowMs(),
    // Wall-clock epoch, so an exported trace correlates with the log lines that cite it.
    // The old trace only carried a performance.now() stamp (which reads as 1970 when
    // interpreted as an epoch).
    startedAtEpochMs: Date.now(),
    frames: makeRing(frameLimit, FRAME_FIELDS),
    replies: makeRing(replyLimit, REPLY_FIELDS),
    replyIntervals: makeRing(replyLimit, ['ms']),
    lastFrame: {},
    // One reusable value object: one small allocation at mint, none per presented frame.
    frameValues: {},
    lastReplyWallMs: -1,
    heldStreak: 0,
    heldWallMs: 0,
    maxHeldMs: 0,
    lastSimGapApplications: 0,
    lastSimGapHeldFrames: 0,
    lastPresentedTimeS: NaN,
    lastSectorName: null,
    lastSectorCode: 0,
    sectorLegend: {},
    overlayVisible: false,
    note: '',
    // Export-time extras (E5 probe): providers push () => ({...}) objects folded into
    // every trace — the sim-lane/SAB state rides the same evidence as the frame data.
    extraProviders: [],
    // The live fence is registered by presentationRunner; the hotkey export reads it.
    fenceProvider: null,
    lastPlayerX: NaN,
    lastPlayerZ: NaN,
    lastHeapMB: 0,
    lastHeapAtMs: 0,
    lastAllocBytesPerSec: 0,
    lastPoseEpoch: null,
    lastPoseSource: null,
    lastLane: null,
    lastTransport: null,
    timeline: [],
    state,
  };

  recorder.noteEvent = (kind, detail) => {
    if (!kind) return;
    const event = {
      wallMs: Math.max(0, nowMs() - recorder.startedAtMs),
      wallEpochMs: recorder.startedAtEpochMs + Math.max(0, nowMs() - recorder.startedAtMs),
      kind,
    };
    if (detail && typeof detail === 'object') Object.assign(event, detail);
    if (recorder.timeline.length >= TIMELINE_EVENTS_MAX) recorder.timeline.shift();
    recorder.timeline.push(event);
  };

  recorder.setOverlayVisible = (visible) => {
    recorder.overlayVisible = visible === true;
  };

  // Diagnostic hotkeys arrive through the input owner: presentationRunner registers one
  // shortcut handler with inputCapture and dispatches presses here. This recorder owns no
  // window listener of its own. Returns true when the press was consumed.
  recorder.onDiagnosticKey = (event) => {
    if (!event || !event.ctrlKey || !event.altKey) return false;
    const key = typeof event.key === 'string' ? event.key.toLowerCase() : '';
    if (key === 'f') {
      event.preventDefault?.();
      recorder.setOverlayVisible(!recorder.overlayVisible);
      return true;
    }
    if (key === 'j') {
      event.preventDefault?.();
      // The hotkey export carries the live fence AND the perf report regardless of how the
      // recorder was minted. `trace.fence` is honestly null before the first fence exists;
      // per-system attribution rides the same evidence export.
      const extra = {};
      try {
        const report = recorder.state?.perfRuntime?.getReport?.();
        if (report && typeof report === 'object') extra.perf = report;
      } catch (_) { /* perf attribution is optional */ }
      void recorder.exportJSON({ fence: recorder.fenceProvider?.() ?? null, extra });
      return true;
    }
    return false;
  };

  // Timed worker turns arrive at the detail cadence. The page drains them in batches.
  recorder.noteWorkerReply = (sample) => {
    if (!sample) return;
    const wall = Number.isFinite(sample.wallMs) ? sample.wallMs : nowMs();
    if (recorder.lastReplyWallMs >= 0) {
      const intervalMs = Math.max(0, wall - recorder.lastReplyWallMs);
      ringPush(recorder.replyIntervals, { ms: intervalMs });
      if (intervalMs >= WORKER_REPLY_GAP_EVENT_MS) {
        recorder.noteEvent('workerReplyGap', { gapMs: intervalMs });
      }
    }
    recorder.lastReplyWallMs = wall;
    ringPush(recorder.replies, {
      wallMs: wall - recorder.startedAtMs,
      workMs: sample.workMs,
      stepsMs: sample.stepsMs,
      packMs: sample.packMs,
      steps: sample.stepsExecuted ?? sample.steps,
      journalRecords: sample.journalRecords,
      events: sample.events,
      stallMs: sample.stallMs,
    });
  };

  // One call per presented frame. Everything is read defensively: a missing probe
  // records as 0 rather than aborting the loop that feeds it.
  recorder.ingestFrame = (sample) => {
    if (!sample) return;
    const now = nowMs();
    const playerRow = sample.playerRow || null;
    const px = playerRow && playerRow.pos ? Number(playerRow.pos.x) : NaN;
    const pz = playerRow && playerRow.pos ? Number(playerRow.pos.z) : NaN;
    const speed = playerRow
      ? Math.hypot(Number(playerRow.vx) || 0, Number(playerRow.vz) || 0)
      : 0;
    const poseFinite = Number.isFinite(px) && Number.isFinite(pz);
    const hasPreviousPose = Number.isFinite(recorder.lastPlayerX)
      && Number.isFinite(recorder.lastPlayerZ);
    let jump = 0;
    if (poseFinite && hasPreviousPose) {
      jump = Math.hypot(px - recorder.lastPlayerX, pz - recorder.lastPlayerZ);
    }
    const rawDtMs = Number.isFinite(sample.rawFrameDtMs)
      ? sample.rawFrameDtMs : sample.frameDtMs;
    const frameDtMs = Number.isFinite(sample.frameDtMs) ? sample.frameDtMs : rawDtMs;
    // The presented clock advances on the CLAMPED frame delta; using the raw 2.6 s callback
    // gave a catch-up jump a 2.6 s-wide bar and hid it. FPS/raw columns keep the unclamped
    // value for hitch truth.
    const dtS = Number.isFinite(frameDtMs) && frameDtMs > 0 ? frameDtMs / 1000 : 0;
    const playbackRate = Number.isFinite(sample.playbackRate) ? sample.playbackRate : 1;
    const timeScale = Number.isFinite(sample.timeScale) ? sample.timeScale : 1;
    const paused = !(timeScale > 0) || sample.docked === true;
    // The E1 verify metric's raw material: a pose that repeats while the body's own
    // velocity is non-zero is the hold-then-jump signature, counted per frame. The first
    // frame has no previous pose and can never be a held frame; a non-finite pose, a body
    // at/below the speed threshold, or a paused/docked present ends the streak. A docked
    // hull can keep its last velocity while the world is frozen — that is not a freeze.
    let heldFrame = 0;
    if (!poseFinite || !hasPreviousPose || !(speed > HELD_SPEED) || paused) {
      recorder.heldStreak = 0;
      recorder.heldWallMs = 0;
    } else if (jump <= HELD_EPSILON_WU) {
      recorder.heldStreak++;
      heldFrame = 1;
      // Wall-time truth: one 2.6 s callback is one held FRAME but 2600 ms of frozen picture.
      recorder.heldWallMs += Number.isFinite(rawDtMs) && rawDtMs > 0 ? rawDtMs : 0;
      if (recorder.heldWallMs > recorder.maxHeldMs) recorder.maxHeldMs = recorder.heldWallMs;
    } else {
      recorder.heldStreak = 0;
      recorder.heldWallMs = 0;
    }
    recorder.lastPlayerX = poseFinite ? px : NaN;
    recorder.lastPlayerZ = poseFinite ? pz : NaN;

    const presentedSpeed = dtS > 0 ? jump / dtS
      : (Number.isFinite(sample.presentedSpeed) ? sample.presentedSpeed : 0);
    // The E1 jump bar is measured against the PRESENTED rate, not the authoritative body
    // speed: at 0.05x sim / 12 fps the old 2*speed*dt bar was ~10x too lenient.
    const jumpBarWu = 2 * speed * playbackRate * timeScale * dtS;
    const jumpRatio = jumpBarWu > 0 ? jump / jumpBarWu : 0;

    // 1 Hz heap sample carried across frames (the probe is not read every frame).
    let heapMB = Number.isFinite(sample.heapMB) ? sample.heapMB : recorder.lastHeapMB;
    if (Number.isFinite(sample.heapMB)) {
      const at = Number.isFinite(sample.wallMs) ? sample.wallMs : now;
      if (recorder.lastHeapAtMs > 0 && at > recorder.lastHeapAtMs && sample.heapMB > 0) {
        const deltaBytes = (sample.heapMB - recorder.lastHeapMB) * 1048576;
        const seconds = (at - recorder.lastHeapAtMs) / 1000;
        recorder.lastAllocBytesPerSec = deltaBytes > 0 && seconds > 0
          ? deltaBytes / seconds : 0;
      }
      recorder.lastHeapMB = sample.heapMB;
      recorder.lastHeapAtMs = at;
      heapMB = sample.heapMB;
    }
    const allocBytesPerSec = Number.isFinite(sample.allocBytesPerSec)
      ? sample.allocBytesPerSec : recorder.lastAllocBytesPerSec;

    const poseEpoch = Number.isFinite(sample.poseEpoch) ? sample.poseEpoch : null;
    if (poseEpoch !== recorder.lastPoseEpoch) {
      recorder.noteEvent('poseEpoch', { from: recorder.lastPoseEpoch, to: poseEpoch });
      recorder.lastPoseEpoch = poseEpoch;
    }
    if (typeof sample.poseSource === 'string') recorder.lastPoseSource = sample.poseSource;
    const lane = typeof sample.lane === 'string' ? sample.lane : recorder.lastLane;
    if (lane !== recorder.lastLane) {
      recorder.noteEvent('lane', { from: recorder.lastLane, to: lane });
      recorder.lastLane = lane;
    }
    const transport = typeof sample.transport === 'string'
      ? sample.transport : recorder.lastTransport;
    if (transport !== recorder.lastTransport) {
      recorder.noteEvent('transport', { from: recorder.lastTransport, to: transport });
      recorder.lastTransport = transport;
    }
    // E1 gap-harness counters: prove in the exported file that the gate withheld packs.
    if (Number.isFinite(sample.simGapApplications)) {
      recorder.lastSimGapApplications = sample.simGapApplications;
    }
    if (Number.isFinite(sample.simGapHeldFrames)) {
      recorder.lastSimGapHeldFrames = sample.simGapHeldFrames;
    }
    // Per-frame sector identity: a numeric code rides the ring; the legend maps it back.
    const sectorName = typeof sample.sector === 'string' && sample.sector
      ? sample.sector : recorder.lastSectorName;
    if (sectorName !== recorder.lastSectorName) {
      recorder.lastSectorName = sectorName;
      recorder.lastSectorCode = hashSectorCode(sectorName);
      if (sectorName) recorder.sectorLegend[recorder.lastSectorCode] = sectorName;
    }
    if (Number.isFinite(sample.presentedTimeS)) {
      recorder.lastPresentedTimeS = sample.presentedTimeS;
    }

    const values = recorder.frameValues;
    values.wallMs = now - recorder.startedAtMs;
    values.wallEpochMs = recorder.startedAtEpochMs + Math.max(0, now - recorder.startedAtMs);
    values.frameDtMs = frameDtMs;
    values.rawFrameDtMs = Number.isFinite(rawDtMs) ? rawDtMs : frameDtMs;
    values.callbackMs = sample.callbackMs;
    values.presentMs = sample.presentMs;
    values.renderMs = sample.renderMs;
    values.renderPrepareMs = sample.renderPrepareMs;
    values.renderDrawMs = sample.renderDrawMs;
    values.renderPostMs = sample.renderPostMs;
    values.uiMs = sample.uiMs;
    values.vfxMs = sample.vfxMs;
    values.feelMs = sample.feelMs;
    values.steps = sample.steps;
    values.simTimeS = sample.simTimeS;
    values.tick = sample.tick;
    values.replyAgeMs = sample.replyAgeMs;
    values.workerWorkMs = sample.workerWorkMs;
    values.workerStepsMs = sample.workerStepsMs;
    values.workerPackMs = sample.workerPackMs;
    values.applyMs = sample.applyMs;
    values.playoutDelayMs = sample.playoutDelayMs;
    values.extrapolateMs = sample.extrapolateMs;
    values.bufferDepthPacks = sample.bufferDepthPacks;
    values.playbackRate = playbackRate;
    values.timeScale = timeScale;
    values.poseEpoch = poseEpoch == null ? 0 : poseEpoch;
    // The presented clock is sampled every frame by presentationRunner; carry the last real
    // sample across a frame whose fence probe was absent, then export it as a column.
    values.presentedTimeS = recorder.lastPresentedTimeS;
    values.playerX = poseFinite ? px : 0;
    values.playerZ = poseFinite ? pz : 0;
    values.playerSpeed = speed;
    values.presentedSpeed = presentedSpeed;
    values.poseJumpWu = jump;
    values.jumpBarWu = jumpBarWu;
    values.jumpRatio = jumpRatio;
    values.heldPoseFrames = heldFrame;
    values.heldMs = recorder.heldWallMs;
    values.drawCalls = sample.drawCalls;
    values.trianglesK = sample.trianglesK;
    values.entityCount = sample.entityCount;
    values.shipCount = sample.shipCount;
    values.spawnsPerSec = sample.spawnsPerSec;
    values.killsPerSec = sample.killsPerSec;
    values.programCount = sample.programCount;
    values.heapMB = heapMB;
    values.hostMemoryMB = sample.hostMemoryMB;
    values.recorderCostMs = sample.recorderCostMs;
    values.allocBytesPerSec = allocBytesPerSec;
    values.popIn = state.render?.drawMisses?.popIn ?? sample.popIn;
    values.lateFirstDraw = state.render?.drawMisses?.lateFirstDraw;
    values.disappeared = state.render?.drawMisses?.disappeared;
    values.lodJump = state.render?.drawMisses?.lodJump;
    values.hiddenAgain = state.render?.drawMisses?.hiddenAgain;
    values.poseSourceCode = codeFor(POSE_SOURCE_CODES, recorder.lastPoseSource);
    values.laneCode = codeFor(LANE_CODES, lane);
    values.transportCode = codeFor(TRANSPORT_CODES, transport);
    values.sectorCode = recorder.lastSectorCode;
    ringPush(recorder.frames, values);
    recorder.lastFrame = values;
  };

  recorder.snapshotSummary = () => {
    const raw = ringStats(recorder.frames, 'rawFrameDtMs');
    const frameWall = ringToArray(recorder.frames, 'wallMs');
    const wallSpanMs = frameWall.length > 1 ? frameWall[frameWall.length - 1] - frameWall[0] : 0;
    let heapStart = 0;
    for (const value of ringToArray(recorder.frames, 'heapMB')) {
      if (value > 0) { heapStart = value; break; }
    }
    return {
      // `fps` is the last frame's instantaneous value; `meanFps` is the ring mean from RAW
      // frame deltas (the loop's 0.25 s clamp would otherwise hide multi-second hitches).
      fps: recorder.lastFrame.rawFrameDtMs > 0 ? 1000 / recorder.lastFrame.rawFrameDtMs : 0,
      meanFps: raw.mean > 0 ? 1000 / raw.mean : 0,
      frameWallSpanMs: wallSpanMs,
      rawFrame: raw,
      workerWork: ringStats(recorder.replies, 'workMs'),
      workerSteps: ringStats(recorder.replies, 'stepsMs'),
      workerApply: ringStats(recorder.frames, 'applyMs'),
      replyStall: ringStats(recorder.replies, 'stallMs'),
      replyInterval: ringStats(recorder.replyIntervals, 'ms'),
      frameCallback: ringStats(recorder.frames, 'callbackMs'),
      present: ringStats(recorder.frames, 'presentMs'),
      poseJump: ringStats(recorder.frames, 'poseJumpWu'),
      jumpRatio: ringStats(recorder.frames, 'jumpRatio'),
      heapMB: {
        start: heapStart,
        end: recorder.lastFrame.heapMB || 0,
      },
      allocBytesPerSec: recorder.lastAllocBytesPerSec,
      heldPoseStreak: recorder.heldStreak,
      maxHeldMs: recorder.maxHeldMs,
    };
  };

  recorder.exportJSON = (options = {}) => {
    const fence = typeof options.fence !== 'undefined'
      ? options.fence
      : (recorder.fenceProvider ? recorder.fenceProvider() : null);
    const columns = {};
    for (const field of FRAME_FIELDS) columns[field] = ringToArray(recorder.frames, field);
    const trace = {
      schema: 'spaceface.frameTruth.v1',
      // Wall-clock epoch fields, so an export correlates with logs and with the video take.
      startedAtEpochMs: recorder.startedAtEpochMs,
      exportedAtEpochMs: Date.now(),
      startedAtWallMs: recorder.startedAtMs,
      exportedAtWallMs: nowMs(),
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
      location: readLocation(),
      note: recorder.note,
      // The generated credits version is a real app identity; a git/build hash only exists
      // when the host produces one (options.build or a boot producer). `build` used to be a
      // permanent null because `__SF_BUILD__` had no producer — do not claim a build stamp.
      appVersion: APP_VERSION,
      buildStamp: typeof options.build === 'string' ? options.build
        : (typeof globalThis !== 'undefined' && typeof globalThis.__SF_BUILD__ === 'string'
          ? globalThis.__SF_BUILD__ : null),
      seed: recorder.state && recorder.state.meta && Number.isFinite(recorder.state.meta.seed)
        ? recorder.state.meta.seed | 0 : null,
      saveSlot: recorder.state && recorder.state.save
        && typeof recorder.state.save.currentSlot === 'string'
        ? recorder.state.save.currentSlot : null,
      settings: readSettingsSummary(recorder.state),
      crossOriginIsolated: typeof globalThis !== 'undefined'
        ? globalThis.crossOriginIsolated === true : false,
      sharedArrayBuffer: typeof SharedArrayBuffer === 'function',
      frameCount: recorder.frames.count,
      columns,
      provenanceLegend: {
        poseSource: POSE_SOURCE_CODES,
        lane: LANE_CODES,
        transport: TRANSPORT_CODES,
        sector: recorder.sectorLegend,
      },
      simGap: {
        applications: recorder.lastSimGapApplications,
        heldFrames: recorder.lastSimGapHeldFrames,
      },
      replies: {
        count: recorder.replies.count,
        wallMs: ringToArray(recorder.replies, 'wallMs'),
        workMs: ringToArray(recorder.replies, 'workMs'),
        stepsMs: ringToArray(recorder.replies, 'stepsMs'),
        packMs: ringToArray(recorder.replies, 'packMs'),
        // No one-to-one reply application in the shared transport. See columns.applyMs.
        applyMs: Array(recorder.replies.count).fill(null),
        steps: ringToArray(recorder.replies, 'steps'),
        journalRecords: ringToArray(recorder.replies, 'journalRecords'),
        events: ringToArray(recorder.replies, 'events'),
        stallMs: ringToArray(recorder.replies, 'stallMs'),
        intervalMs: ringToArray(recorder.replyIntervals, 'ms'),
      },
      events: recorder.timeline.slice(),
      drawEvents: state.render?.drawEvents?.slice() || [],
      summary: recorder.snapshotSummary(),
      fence: fence && typeof fence.getPlayoutDiagnostics === 'function'
        ? fence.getPlayoutDiagnostics() : null,
    };
    const last = recorder.lastFrame;
    trace.playbackRate = Number.isFinite(last.playbackRate) ? last.playbackRate : null;
    trace.timeScale = Number.isFinite(last.timeScale) ? last.timeScale : null;
    trace.poseEpoch = Number.isFinite(last.poseEpoch) ? last.poseEpoch : null;
    trace.poseSource = typeof options.poseSource === 'string' ? options.poseSource
      : recorder.lastPoseSource;
    trace.mode = recorder.state && typeof recorder.state.mode === 'string'
      ? recorder.state.mode : null;
    trace.sector = recorder.state && recorder.state.world
      && recorder.state.world.currentSectorId != null
      ? String(recorder.state.world.currentSectorId) : null;
    if (typeof options.extra === 'object' && options.extra) Object.assign(trace, options.extra);
    for (const provider of recorder.extraProviders) {
      try {
        const extra = provider();
        if (extra && typeof extra === 'object') Object.assign(trace, extra);
      } catch (_) { /* a broken probe never blocks the export */ }
    }
    const simLane = trace.simLane && typeof trace.simLane === 'object' ? trace.simLane : null;
    trace.lane = typeof options.lane === 'string' ? options.lane
      : (simLane && typeof simLane.lane === 'string' ? simLane.lane : recorder.lastLane);
    trace.transport = typeof options.transport === 'string' ? options.transport
      : (simLane && (typeof simLane.clockOwner === 'string' || typeof simLane.workerClockMode === 'string')
        ? (simLane.clockOwner || simLane.workerClockMode) : recorder.lastTransport);
    const text = JSON.stringify(trace);
    if (options.download !== false) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      download(`frame-truth-${stamp}.json`, text);
    }
    return trace;
  };

  if (typeof window !== 'undefined') {
    window.__SF_FRAME_TRUTH__ = recorder;
  }
  state.frameTruth = recorder;
  return recorder;
}

/** Frame overlay auto-enable from the boot URL (?frameTruth=1). */
export function frameTruthRequestedByParam(search) {
  try {
    return new URLSearchParams(search || '').get('frameTruth') === '1';
  } catch (_) {
    return false;
  }
}
