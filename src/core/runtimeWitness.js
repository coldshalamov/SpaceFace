// 1 Hz flight recorder for agents. Source inspection cannot see a frozen canvas or a hitch.
// window.__SF_WITNESS__ is the live surface; probes write a plain-language report from it.
import { numberOr as finite } from './math.js';
import { FRAME_DT_CLAMP_MS, hitchThresholdForBudget } from './hitchClassifier.js';
import { normalizeWorldResolution, worldRasterPlan } from './videoSettingsDefaults.js';

export const RUNTIME_WITNESS_SCHEMA = 'spaceface.runtimeWitness.v1';
export const RUNTIME_WITNESS_RING = 32;
export const RUNTIME_WITNESS_PERIOD_MS = 1000;

const PHASE_NAMES = Object.freeze([
  'sim',
  'simFrame',
  'presentation',
  'render',
  'vfx',
  'feel',
  'ui',
  'admission',
]);

function hypot2(x, z) {
  return Math.hypot(finite(x), finite(z));
}

function errorText(err) {
  if (err == null) return null;
  if (typeof err === 'string') return err.slice(0, 240);
  if (typeof err.message === 'string' && err.message) return err.message.slice(0, 240);
  return String(err).slice(0, 240);
}

function formatNamedCounts(map, separator = ' | ') {
  if (!map || typeof map !== 'object') return '';
  return Object.entries(map)
    .filter(([, count]) => Number(count) > 0)
    .sort((a, b) => (Number(b[1]) - Number(a[1])) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([name, count]) => `${name} ${count}`)
    .join(separator);
}

/**
 * Extra hitch-attribution lines. Omitted when the blob predates these fields.
 */
export function formatHitchAttributionDetailLines(histogram) {
  if (!histogram || typeof histogram !== 'object') return [];
  const lines = [];
  if (histogram.bySimSystem && typeof histogram.bySimSystem === 'object') {
    const text = formatNamedCounts(histogram.bySimSystem);
    if (text) lines.push(`- sim hitch systems (fully measured): ${text}`);
  }
  if (histogram.bySimSystemPartial && typeof histogram.bySimSystemPartial === 'object') {
    const text = formatNamedCounts(histogram.bySimSystemPartial);
    if (text) lines.push(`- sim hitch systems (partially measured, incomplete evidence): ${text}`);
  }
  if (histogram.simStepHistogram && typeof histogram.simStepHistogram === 'object') {
    const buckets = histogram.simStepHistogram;
    const zero = Number(buckets[0] ?? buckets['0']) || 0;
    const one = Number(buckets[1] ?? buckets['1']) || 0;
    const two = Number(buckets[2] ?? buckets['2']) || 0;
    const three = Number(buckets[3] ?? buckets['3']) || 0;
    const fourPlus = Number(buckets['4+']) || 0;
    if (zero || one || two || three || fourPlus) {
      lines.push(`- sim steps in hitch frames: 0x ${zero} | 1x ${one} | 2x ${two} | 3x ${three} | 4+x ${fourPlus}`);
    }
  }
  const measuredFrames = Number(histogram.simMeasuredFrames);
  const partialFrames = Number(histogram.simPartiallyMeasuredFrames);
  const unmeasuredFrames = Number(histogram.simUnmeasuredFrames);
  const zeroStepFrames = Number(histogram.simZeroStepFrames);
  const hasCoverageFields = histogram.simMeasuredFrames != null
    || histogram.simPartiallyMeasuredFrames != null
    || histogram.simUnmeasuredFrames != null
    || histogram.simZeroStepFrames != null;
  if (hasCoverageFields) {
    const full = Number.isFinite(measuredFrames) ? measuredFrames : 0;
    const partial = Number.isFinite(partialFrames) ? partialFrames : 0;
    const unmeasured = Number.isFinite(unmeasuredFrames) ? unmeasuredFrames : 0;
    const zeroStep = Number.isFinite(zeroStepFrames) ? zeroStepFrames : 0;
    if (full > 0
      && Number.isFinite(Number(histogram.simOwnedSystemTotalMs))
      && Number.isFinite(Number(histogram.simOwnedPhaseMs))) {
      const accounted = Number(histogram.simOwnedSystemTotalMs);
      const simFrame = Number(histogram.simOwnedPhaseMs);
      lines.push(
        `- sim frame accounting: systems accounted ${accounted.toFixed(1)} of ${simFrame.toFixed(1)} ms over ${full} fully-measured hitch frames`,
      );
    }
    if (full > 0 || partial > 0 || unmeasured > 0 || zeroStep > 0 || Number(histogram.counts?.sim) > 0) {
      lines.push(
        `- sim hitch coverage: fully measured ${full} | partially measured ${partial} | unmeasured ${unmeasured} | no sim steps ${zeroStep}`,
      );
    }
  }
  if (Number(histogram.residualFrames) > 0) {
    const frames = Number(histogram.residualFrames);
    const mean = Number(histogram.residualMsTotal) / frames;
    const phases = formatNamedCounts(histogram.unknownLargestPhase);
    lines.push(
      `- unknown residual: mean ${mean.toFixed(1)} ms unattributed interval over ${frames} hitch frames; largest measured phase: ${phases || 'none'}`,
    );
  }
  if (Number(histogram.intervalFrames) > 0) {
    const intervalFrames = Number(histogram.intervalFrames);
    const meanFrameMs = Number(histogram.frameMsTotal) / intervalFrames;
    const meanCallbackInterval = Number(histogram.callbackIntervalMsTotal) / intervalFrames;
    const meanDisagreement = Number(histogram.intervalDisagreementMsTotal) / intervalFrames;
    lines.push(
      `- frame interval vs measured callback interval: mean frameMs ${meanFrameMs.toFixed(1)} | mean callbackInterval ${meanCallbackInterval.toFixed(1)} | mean disagreement ${meanDisagreement.toFixed(1)} ms over ${intervalFrames} hitch frames`,
    );
    const medianMs = Number(histogram.intervalDisagreementMedianMs);
    if (Number.isFinite(medianMs)) {
      const medianCount = Number.isFinite(Number(histogram.intervalDisagreementMedianCount))
        ? Number(histogram.intervalDisagreementMedianCount)
        : 0;
      const clampedFrames = Number(histogram.intervalClampedFrames) || 0;
      let intervalLine = `- interval disagreement: mean ${meanDisagreement.toFixed(1)} | median ${medianMs.toFixed(1)} ms over ${intervalFrames} hitch frames (median over last ${medianCount} of ${intervalFrames}); frames at the ${FRAME_DT_CLAMP_MS} ms frame-dt clamp: ${clampedFrames}`;
      // On a clamped frame frameMs is pinned at the clamp, so the disagreement is the only
      // record of the wall gap the clamp could not report. Divide only when the count is
      // real: clampedFrames 0 would print NaN and read as a measured fact.
      const clampedTotal = Number(histogram.intervalClampedDisagreementMsTotal);
      if (clampedFrames > 0 && Number.isFinite(clampedTotal)) {
        intervalLine += `; mean disagreement on the clamped frames ${(clampedTotal / clampedFrames).toFixed(1)} ms`;
      }
      lines.push(intervalLine);
    }
  }
  if (Number(histogram.schedulingFrames) > 0) {
    const schedulingFrames = Number(histogram.schedulingFrames);
    const meanGap = Number(histogram.schedulingExternalGapMsTotal) / schedulingFrames;
    const meanDispatchLag = Number(histogram.schedulingDispatchLagMsTotal) / schedulingFrames;
    const gapDominant = Number(histogram.schedulingGapDominant) || 0;
    const dispatchDominant = Number(histogram.schedulingDispatchDominant) || 0;
    lines.push(
      `- externalScheduling split: mean gap ${meanGap.toFixed(1)} ms | mean dispatch lag ${meanDispatchLag.toFixed(1)} ms | gap dominant ${gapDominant} | dispatch dominant ${dispatchDominant} over ${schedulingFrames} frames`,
    );
  }
  return lines;
}

const CANVAS_IDS = new WeakMap();
let nextCanvasId = 1;

function canvasWitnessId(canvas) {
  if (!canvas || typeof canvas !== 'object') return null;
  let id = CANVAS_IDS.get(canvas);
  if (id == null) {
    id = nextCanvasId++;
    CANVAS_IDS.set(canvas, id);
  }
  return id;
}

function readContextLost(state) {
  const recovery = state?.render?.contextRecovery;
  if (recovery?.pending === true || !!recovery?.lastError || state?.render?.contextLost === true) {
    return true;
  }
  try {
    const gl = state?.render?.renderer?.getContext?.();
    if (gl && typeof gl.isContextLost === 'function') return gl.isContextLost() === true;
  } catch (_) {
    return true;
  }
  return false;
}

// The clamp renderer.js applies to render.renderScaleOverride (a probe's multiplier on the buffer ratio).
function witnessedRenderScale(state) {
  const override = state?.render?.renderScaleOverride;
  return Number.isFinite(override) ? Math.max(0.5, Math.min(2, override)) : 1;
}

function collectWorldRaster(state, canvas) {
  const view = canvas?.ownerDocument?.defaultView;
  if (!(view?.innerWidth > 0 && view.innerHeight > 0)) return null;
  const resolution = normalizeWorldResolution(state?.settings?.video?.resolution);
  // The drawing buffer is the display; the scene is drawn at the Render resolution inside it.
  const plan = worldRasterPlan(view.innerWidth, view.innerHeight, view.devicePixelRatio,
    state?.settings?.video?.pixelRatioCap, resolution, witnessedRenderScale(state));
  const bufferExpectedWidth = plan.bufferWidth;
  const bufferExpectedHeight = plan.bufferHeight;
  const expectedWidth = plan.contentWidth;
  const expectedHeight = plan.contentHeight;
  let scene = null;
  try { scene = state.render?.readWorldRaster?.() ?? null; } catch (_) { /* diagnostics unavailable */ }
  const dimension = value => Number.isSafeInteger(value) && value > 0 ? value : null;
  const bufferWidth = dimension(canvas.width);
  const bufferHeight = dimension(canvas.height);
  const sceneWidth = dimension(scene?.width);
  const sceneHeight = dimension(scene?.height);
  const bufferMatches = bufferWidth == null || bufferHeight == null ? null
    : bufferWidth === bufferExpectedWidth && bufferHeight === bufferExpectedHeight;
  const sceneMatches = sceneWidth == null || sceneHeight == null ? null
    : sceneWidth === expectedWidth && sceneHeight === expectedHeight;
  const matches = bufferMatches === false || sceneMatches === false ? false
    : bufferMatches === true && sceneMatches === true ? true : null;
  return { resolution, expectedWidth, expectedHeight, bufferExpectedWidth, bufferExpectedHeight, bufferWidth, bufferHeight, sceneWidth, sceneHeight,
    path: scene?.path ?? null, matches };
}

function rankPhases(state) {
  const phases = state?.perfRuntime?.getReport?.()?.phases;
  if (!phases) return [];
  const ranks = [];
  for (const name of PHASE_NAMES) {
    const stat = phases[name];
    if (!stat) continue;
    const p95 = finite(stat.p95);
    const avg = finite(stat.avg);
    const max = finite(stat.max);
    if (p95 <= 0 && avg <= 0 && max <= 0) continue;
    ranks.push({ name, p95, avg, max });
  }
  ranks.sort((a, b) => b.p95 - a.p95 || b.avg - a.avg);
  return ranks.slice(0, 6);
}

function copySample(dst, src) {
  dst.wallMs = src.wallMs;
  dst.simTime = src.simTime;
  dst.tick = src.tick;
  dst.mode = src.mode;
  dst.clockScale = src.clockScale;
  dst.posX = src.posX;
  dst.posZ = src.posZ;
  dst.hasPos = src.hasPos;
  dst.speed = src.speed;
  dst.lifecycle = src.lifecycle;
  dst.suspended = src.suspended;
  dst.documentHidden = src.documentHidden;
  dst.visibilityState = src.visibilityState;
  dst.executedFrames = src.executedFrames;
  dst.renderUpdates = src.renderUpdates;
  dst.rendererFrame = src.rendererFrame;
  dst.rendererFrameObserved = src.rendererFrameObserved === true;
  dst.worldSubmittedFrames = src.worldSubmittedFrames;
  dst.worldSubmissionsObserved = src.worldSubmissionsObserved === true;
  dst.drawCalls = src.drawCalls;
  dst.costs = Array.isArray(src.costs) ? src.costs.slice() : [];
  dst.contextLost = src.contextLost;
  dst.contextLossCount = src.contextLossCount ?? null;
  dst.canvasId = src.canvasId ?? null;
  dst.canvasDetached = src.canvasDetached === true;
  dst.worldRaster = src.worldRaster ? { ...src.worldRaster } : null;
  dst.lastFrameError = src.lastFrameError;
  dst.frameErrorCount = src.frameErrorCount;
  dst.callbackMs = src.callbackMs;
  dst.callbackIntervalMs = src.callbackIntervalMs;
  dst.simMs = src.simMs;
  dst.renderMs = src.renderMs;
  dst.vfxMs = src.vfxMs;
  dst.uiMs = src.uiMs;
  dst.admissionMs = src.admissionMs;
  dst.topPhase = src.topPhase;
  dst.topPhaseP95 = src.topPhaseP95;
  dst.fenceBytesPacked = src.fenceBytesPacked;
  dst.worldSpawnLimited = src.worldSpawnLimited;
  dst.worldSpawnCriticalDeferred = src.worldSpawnCriticalDeferred;
  dst.geometryPending = src.geometryPending;
  dst.fieldCount = src.fieldCount;
  dst.tetherCount = src.tetherCount;
  dst.trafficCount = src.trafficCount;
  dst.hitch = src.hitch;
  return dst;
}

function emptySample() {
  return {
    wallMs: 0,
    simTime: 0,
    tick: 0,
    mode: null,
    clockScale: 1,
    posX: 0,
    posZ: 0,
    hasPos: false,
    speed: 0,
    lifecycle: null,
    suspended: false,
    documentHidden: false,
    visibilityState: null,
    executedFrames: 0,
    renderUpdates: 0,
    rendererFrame: 0,
    rendererFrameObserved: false,
    worldSubmittedFrames: 0,
    worldSubmissionsObserved: false,
    drawCalls: 0,
    costs: [],
    contextLost: false,
    contextLossCount: null,
    canvasId: null,
    canvasDetached: false,
    worldRaster: null,
    lastFrameError: null,
    frameErrorCount: 0,
    callbackMs: 0,
    callbackIntervalMs: 0,
    simMs: 0,
    renderMs: 0,
    vfxMs: 0,
    uiMs: 0,
    admissionMs: 0,
    topPhase: null,
    topPhaseP95: 0,
    fenceBytesPacked: 0,
    worldSpawnLimited: 0,
    worldSpawnCriticalDeferred: 0,
    geometryPending: 0,
    fieldCount: 0,
    tetherCount: 0,
    trafficCount: 0,
    hitch: false,
  };
}

function readLiveFieldCount(state) {
  if (state?.fields) {
    if (Number.isFinite(state.fields.count)) return Math.max(0, state.fields.count);
    if (Number.isFinite(state.fields.liveCount)) return Math.max(0, state.fields.liveCount);
    if (Number.isFinite(state.fields.telemetry?.fields)) return Math.max(0, state.fields.telemetry.fields);
    if (Array.isArray(state.fields.snapshot)) return state.fields.snapshot.length;
    if (Array.isArray(state.fields.active)) return state.fields.active.length;
  }
  if (state?.fieldsRuntime && Number.isFinite(state.fieldsRuntime.count)) {
    return Math.max(0, state.fieldsRuntime.count);
  }
  if (Number.isFinite(state?.player?.fieldCount)) return Math.max(0, state.player.fieldCount);
  if (Number.isFinite(state?.fieldCount)) return Math.max(0, state.fieldCount);
  if (Number.isFinite(state?.fieldsCount)) return Math.max(0, state.fieldsCount);
  return 0;
}

function readLiveTetherCount(state) {
  if (state?.tether) {
    if (Number.isFinite(state.tether.count)) return Math.max(0, state.tether.count);
    if (Number.isFinite(state.tether.activeCount)) return Math.max(0, state.tether.activeCount);
  }
  if (Number.isFinite(state?.player?.tetherCount)) return Math.max(0, state.player.tetherCount);
  if (Number.isFinite(state?.player?.tether?.count)) return Math.max(0, state.player.tether.count);
  if (Number.isFinite(state?.tetherCount)) return Math.max(0, state.tetherCount);
  const byId = state?.combat?.attachments?.byId;
  if (byId && typeof byId === 'object') {
    let count = 0;
    for (const id in byId) {
      if (Object.prototype.hasOwnProperty.call(byId, id) && byId[id]?.state === 'active') {
        count++;
      }
    }
    return count;
  }
  if (state?.player?.tether?.active === true) return 1;
  return 0;
}

function readLiveTrafficCount(state) {
  if (state?.traffic) {
    if (Number.isFinite(state.traffic.count)) return Math.max(0, state.traffic.count);
    if (Number.isFinite(state.traffic.liveCount)) return Math.max(0, state.traffic.liveCount);
    if (Array.isArray(state.traffic.freighters)) return state.traffic.freighters.length;
  }
  if (Number.isFinite(state?.player?.trafficCount)) return Math.max(0, state.player.trafficCount);
  if (Number.isFinite(state?.trafficCount)) return Math.max(0, state.trafficCount);
  return 0;
}

/**
 * One live sample from the running game. Safe to call from rAF, a 1 Hz timer, or page.evaluate.
 */
export function collectRuntimeWitnessSample(state, extras = {}, wallMs = Date.now()) {
  const diagnostics = extras.diagnostics || {};
  const player = state?.entities?.get?.(state.playerId);
  const pos = player?.pos;
  const vel = player?.vel;
  const renderer = state?.render?.renderer;
  const rendererInfo = renderer?.info?.render || null;
  // diagnostics.info is the completed-frame mirror captured immediately before Three's live
  // renderer.info counters are reset. Sampling renderer.info later sees the next frame's empty
  // counters and falsely reports zero draws on a healthy multi-pass frame.
  const completedRenderInfo = state?.render?.diagnostics?.info || null;
  const frameSample = state?.perfRuntime?.readFrameSample?.() || null;
  const costs = extras.costs || rankPhases(state);
  const top = costs[0] || null;
  const callbackMs = finite(frameSample?.callbackMs);
  const sample = extras.into || emptySample();
  sample.wallMs = finite(wallMs, Date.now());
  sample.simTime = finite(state?.simTime);
  sample.tick = finite(state?.tick);
  sample.mode = state?.mode || null;
  sample.clockScale = finite(state?.timeScale, 1);
  sample.hasPos = !!(pos && Number.isFinite(pos.x) && Number.isFinite(pos.z));
  sample.posX = sample.hasPos ? finite(pos.x) : 0;
  sample.posZ = sample.hasPos ? finite(pos.z) : 0;
  sample.speed = vel ? hypot2(vel.x, vel.z) : 0;
  sample.lifecycle = extras.lifecycleState || diagnostics.lifecycleState || null;
  sample.suspended = extras.suspended === true || diagnostics.suspended === true;
  sample.documentHidden = typeof document !== 'undefined' ? document.hidden === true : false;
  sample.visibilityState = diagnostics.visibilityState
    || (typeof document !== 'undefined' ? document.visibilityState : null);
  sample.executedFrames = finite(diagnostics.executedFrames);
  sample.renderUpdates = finite(diagnostics.renderUpdates);
  const rendererFrame = Number(rendererInfo?.frame);
  sample.rendererFrameObserved = Number.isFinite(rendererFrame);
  sample.rendererFrame = sample.rendererFrameObserved ? rendererFrame : 0;
  sample.worldSubmissionsObserved = Number.isFinite(state?.render?.worldSubmittedFrames);
  sample.worldSubmittedFrames = finite(state?.render?.worldSubmittedFrames);
  sample.drawCalls = finite(completedRenderInfo?.calls, finite(rendererInfo?.calls));
  sample.contextLost = readContextLost(state);
  const lossCount = state?.render?.contextRecovery?.losses;
  sample.contextLossCount = Number.isSafeInteger(lossCount) && lossCount >= 0 ? lossCount : null;
  const canvas = renderer?.domElement;
  sample.canvasId = canvasWitnessId(canvas);
  sample.canvasDetached = canvas?.isConnected === false;
  sample.worldRaster = collectWorldRaster(state, canvas);
  sample.lastFrameError = errorText(diagnostics.lastFrameError);
  sample.frameErrorCount = finite(diagnostics.frameErrorCount);
  sample.callbackMs = callbackMs;
  sample.callbackIntervalMs = finite(frameSample?.callbackIntervalMs);
  sample.simMs = finite(frameSample?.simMs);
  sample.renderMs = finite(frameSample?.renderMs);
  sample.vfxMs = finite(frameSample?.vfxMs);
  sample.uiMs = finite(frameSample?.uiMs);
  sample.admissionMs = finite(frameSample?.admissionMs);
  sample.topPhase = top?.name || null;
  sample.topPhaseP95 = finite(top?.p95);
  // MACH-09: bytes the presentation fence packed on its last commit. The renderer publishes it on
  // state.render.snapshotFence; the report reduces it to p50/p95 across the sample window.
  sample.fenceBytesPacked = finite(state?.render?.snapshotFence?.bytes);
  // MACH-06: world.js counts its own spawn-authority outcomes at emit time on
  // state.world.spawnWitness; the witness reports cumulative totals plus the window delta so a
  // dense scene's clamping is visible without a per-event log.
  const spawnWitness = state?.world?.spawnWitness;
  sample.worldSpawnLimited = finite(spawnWitness?.limited);
  sample.worldSpawnCriticalDeferred = finite(spawnWitness?.criticalDeferred);
  // MACH-07: the live geometry queue publishes one number — roots still pending — on
  // state.render.geometryPending (pipelineAutoFlushPolicy.publishGeometryPending reads the
  // queue stats). The witness prints it so an arrival drain is a number falling to 0, not a
  // per-mesh flag an agent has to hunt for.
  sample.geometryPending = finite(state?.render?.geometryPending);
  // MACH-10: live counts for fields, tethers, and traffic.
  sample.fieldCount = readLiveFieldCount(state);
  sample.tetherCount = readLiveTetherCount(state);
  sample.trafficCount = readLiveTrafficCount(state);
  sample.hitch = Math.max(callbackMs, sample.callbackIntervalMs) >= witnessHitchThresholdMs(state);
  sample.costs = costs;
  return sample;
}

// A witness "hitch" is a missed present on the cadence the player is actually on. The old fixed
// 33.4 ms threshold described a 60 Hz budget and counted every healthy 30 Hz frame as a hitch.
export function witnessHitchThresholdMs(state) {
  const cap = Number(state?.render?.frameCap) || 0;
  const displayHz = Number(state?.render?.displayHz) || 60;
  const budgetMs = cap > 0 ? 1000 / cap : 1000 / displayHz;
  return hitchThresholdForBudget(budgetMs);
}

function delta(last, first, key) {
  return finite(last?.[key]) - finite(first?.[key]);
}

/**
 * Classify a window of samples. A moving sim clock is not a live 3D picture.
 */
export function classifyRuntimeWitness(samples, { canvasHashes = [] } = {}) {
  if (!Array.isArray(samples) || samples.length < 4) {
    return {
      ok: null,
      kind: 'inconclusive',
      headline: 'Not enough runtime samples yet.',
      next: 'Let the game run a few seconds, then read window.__SF_WITNESS__.verdict().',
      facts: { sampleCount: samples?.length || 0 },
    };
  }

  const tail = samples.slice(-8);
  const first = tail[0];
  const last = tail[tail.length - 1];
  let contextLossCount = null;
  let canvasId = null;
  let contextLossDuringWindow = false;
  let canvasReplacedDuringWindow = false;
  let canvasDetachedDuringWindow = false;
  for (const row of tail) {
    if (row.contextLost === true) contextLossDuringWindow = true;
    if (Number.isSafeInteger(row.contextLossCount)) {
      if (contextLossCount != null && row.contextLossCount > contextLossCount) contextLossDuringWindow = true;
      contextLossCount = row.contextLossCount;
    }
    if (row.canvasId != null) {
      if (canvasId != null && row.canvasId !== canvasId) canvasReplacedDuringWindow = true;
      canvasId = row.canvasId;
    }
    if (row.mode === 'flight' && row.canvasDetached === true) canvasDetachedDuringWindow = true;
  }
  const simDelta = delta(last, first, 'simTime');
  const frameDelta = delta(last, first, 'executedFrames');
  const renderDelta = delta(last, first, 'renderUpdates');
  const rendererObserved = first.rendererFrameObserved === true && last.rendererFrameObserved === true;
  const rendererFrameDelta = rendererObserved ? delta(last, first, 'rendererFrame') : null;
  const worldSubmissionsObserved = first.worldSubmissionsObserved === true && last.worldSubmissionsObserved === true;
  const worldSubmissionDelta = worldSubmissionsObserved ? delta(last, first, 'worldSubmittedFrames') : null;
  const errorDelta = delta(last, first, 'frameErrorCount');
  const posDelta = first.hasPos && last.hasPos
    ? hypot2(last.posX - first.posX, last.posZ - first.posZ)
    : 0;
  const hashes = Array.isArray(canvasHashes) ? canvasHashes.filter(Boolean) : [];
  const canvasChanged = hashes.length >= 2 && new Set(hashes).size > 1;
  const canvasStuck = hashes.length >= 2 && new Set(hashes).size === 1;
  const hitchCount = tail.filter((row) => row.hitch === true).length;
  const picture = last.picture && typeof last.picture === 'object' ? last.picture : null;
  const worldRaster = last.worldRaster ?? null;
  const worldRasterMismatch = tail.findLast(row => row.worldRaster?.matches === false)?.worldRaster ?? null;
  const firstPresented = first.presented && typeof first.presented === 'object'
    ? first.presented : null;
  const lastPresented = last.presented && typeof last.presented === 'object'
    ? last.presented : null;
  const maxHeldPresentDeltaMs = firstPresented && lastPresented
    && Number.isFinite(Number(firstPresented.maxHeldMs))
    && Number.isFinite(Number(lastPresented.maxHeldMs))
    ? Math.max(0, Number(lastPresented.maxHeldMs) - Number(firstPresented.maxHeldMs)) : null;
  const presentedGapsDelta = firstPresented && lastPresented
    && Number.isFinite(Number(firstPresented.gapsOver100))
    && Number.isFinite(Number(lastPresented.gapsOver100))
    ? Math.max(0, Number(lastPresented.gapsOver100) - Number(firstPresented.gapsOver100)) : null;
  const topPhase = last.topPhase || null;
  const facts = {
    sampleCount: tail.length,
    simDelta,
    frameDelta,
    renderDelta,
    rendererFrameDelta,
    worldSubmissionDelta,
    posDelta,
    errorDelta,
    canvasChanged,
    canvasStuck,
    canvasHashCount: hashes.length,
    hitchCount,
    mode: last.mode,
    clockScale: last.clockScale,
    lifecycle: last.lifecycle,
    suspended: last.suspended,
    documentHidden: last.documentHidden,
    contextLost: last.contextLost === true,
    contextLossDuringWindow,
    canvasReplacedDuringWindow,
    canvasDetachedDuringWindow,
    lastFrameError: last.lastFrameError,
    frameErrorCount: last.frameErrorCount,
    topPhase,
    topPhaseP95: last.topPhaseP95,
    speed: last.speed,
    worldRaster,
    worldRasterMismatch,
    contentNative: picture ? picture.contentNative !== false : null,
    contentScale: picture ? picture.contentScale ?? null : null,
    effectiveSceneScale: picture ? picture.effectiveSceneScale ?? null : null,
    casSharpenActive: picture ? picture.casSharpenActive ?? null : null,
    maxHeldPresentDeltaMs,
    presentedGapsDelta,
  };

  if (last.contextLost === true) {
    return {
      ok: false,
      kind: 'gpu-lost',
      headline: 'The GPU context is lost. The 3D world cannot present until it restores.',
      next: 'Look at context recovery and the last WebGL error. Do not tune gameplay code.',
      facts,
    };
  }

  if (contextLossDuringWindow) {
    return {
      ok: false,
      kind: 'gpu-interrupted',
      headline: 'A GPU context loss interrupted this presentation window.',
      next: 'Check recovery, then sample a fresh window of completed world frames.',
      facts,
    };
  }

  if (last.mode === 'flight' && last.canvasDetached === true) {
    return {
      ok: false,
      kind: 'canvas-detached',
      headline: 'The flight renderer points to a canvas detached from the page.',
      next: 'Check the canvas handoff and sample new completed frames on the attached canvas.',
      facts,
    };
  }

  if (canvasReplacedDuringWindow || canvasDetachedDuringWindow) {
    return {
      ok: null,
      kind: 'picture-source-changed',
      headline: 'The flight canvas was replaced or detached during this presentation window.',
      next: 'Sample a fresh window on the current canvas before judging presentation.',
      facts,
    };
  }

  if (last.mode === 'loading' && simDelta < 0.25 && frameDelta < 5) {
    return {
      ok: false,
      kind: 'loading-stuck',
      headline: 'The loader is still up and the simulation is not advancing.',
      next: 'Find which loading wait never returned (shaders, GPU upload, authored assets).',
      facts,
    };
  }

  if (last.suspended === true && frameDelta <= 1 && simDelta < 0.25) {
    return {
      ok: false,
      kind: 'loop-suspended',
      headline: 'The animation loop is suspended, so the 3D world will sit on the last picture.',
      next: `Lifecycle is ${last.lifecycle || 'unknown'}. Check pause, occlusion, and document.hidden.`,
      facts,
    };
  }

  if (last.clockScale === 0 && simDelta < 0.25) {
    return {
      ok: false,
      kind: 'time-paused',
      headline: 'Simulation time scale is zero, so the world clock is frozen.',
      next: 'Check pause overlay and time-effect scale before treating this as a render bug.',
      facts,
    };
  }

  if (frameDelta <= 1 && simDelta < 0.25) {
    return {
      ok: false,
      kind: 'loop-dead',
      headline: 'The animation loop itself has stopped. HTML can still work while the 3D world sits still.',
      next: 'Look at rAF scheduling, lifecycle, and the last frame error. Do not optimize a random system.',
      facts,
    };
  }

  if (errorDelta >= 3 && last.lastFrameError) {
    return {
      ok: false,
      kind: 'draw-throwing',
      headline: `The loop is catching a draw/frame error every tick: ${last.lastFrameError}`,
      next: 'Fix that throw. HUD staying alive is expected because overlay still runs.',
      facts,
    };
  }

  if (simDelta >= 1 && (worldSubmissionsObserved
      ? worldSubmissionDelta <= 1 : rendererObserved && rendererFrameDelta <= 1)) {
    return {
      ok: false,
      kind: 'draw-dead',
      headline: 'The simulation is still running, but world submissions have stopped. The HUD can keep animating over the last 3D picture.',
      next: last.lastFrameError
        ? `Last frame error: ${last.lastFrameError}`
        : 'Look at renderer.submit / WebGL present, not sim or HUD code.',
      facts,
    };
  }

  if (simDelta >= 1 && canvasStuck) {
    return {
      ok: false,
      kind: 'draw-dead',
      headline: 'The simulation moved, but the 3D canvas pixels did not change.',
      next: 'Presentation is dead. Do not treat a moving sim clock as a healthy game.',
      facts,
    };
  }

  const rendererLive = worldSubmissionsObserved
    ? worldSubmissionDelta >= 2 : rendererObserved && rendererFrameDelta >= 2;
  const pictureLive = rendererLive || canvasChanged;
  if (simDelta >= 0.5 && frameDelta >= 8 && pictureLive && !canvasStuck) {
    if (maxHeldPresentDeltaMs != null && maxHeldPresentDeltaMs > 100) {
      return {
        ok: false,
        kind: 'world-hold',
        headline: `The presented world held for ${Math.round(maxHeldPresentDeltaMs)} ms while time advanced.`,
        next: 'Check fence pack silence, the worker lane, and the presented-clock cap before tuning frame cost.',
        facts,
      };
    }
    if (worldRasterMismatch) {
      const { expectedWidth, expectedHeight, bufferExpectedWidth, bufferExpectedHeight, bufferWidth, bufferHeight, sceneWidth, sceneHeight } = worldRasterMismatch;
      return {
        ok: false,
        kind: 'resolution-mismatch',
        headline: `The world should draw at ${expectedWidth}×${expectedHeight} inside a ${bufferExpectedWidth}×${bufferExpectedHeight} canvas. The canvas measured ${rasterSize(bufferWidth, bufferHeight)} and the scene ${rasterSize(sceneWidth, sceneHeight)}.`,
        next: 'Check the active post route and the drawing-buffer size.',
        facts,
      };
    }
    if (worldRaster && worldRaster.matches !== true) {
      return {
        ok: null,
        kind: 'resolution-unobserved',
        headline: 'The canvas or active scene size was unavailable in this presentation window.',
        next: 'Sample after the selected presentation route completes a world frame.',
        facts,
      };
    }
    if (!worldRaster && picture?.contentNative === false) {
      return {
        ok: false,
        kind: 'soft-picture',
        headline: `The world is presenting below 1:1 content`
          + ` (scene ${finite(picture.effectiveSceneScale).toFixed(2)},`
          + ` CAS ${picture.casSharpenActive === true ? 'sharpen' : 'off'}).`,
        next: 'Restore content scale 1.0 or prove a matched cadence gain; a native drawing buffer is not a native picture.',
        facts,
      };
    }
    const hitchHeavy = hitchCount >= Math.max(3, Math.floor(tail.length * 0.4));
    if (hitchHeavy) {
      return {
        ok: false,
        kind: 'hitching',
        headline: `The picture is updating, but ${hitchCount} of the last ${tail.length} samples were hitches. Biggest bucket: ${topPhase || 'unknown'}.`,
        next: topPhase
          ? `Only touch ${topPhase}. Do not invent a system around the first file you open.`
          : 'Read the ranked phase list in the witness report before editing.',
        facts,
      };
    }
    return {
      ok: true,
      kind: 'presenting',
      headline: topPhase
        ? `The 3D world is presenting. Biggest recent cost: ${topPhase} (p95 ${finite(last.topPhaseP95).toFixed(1)} ms).`
        : 'The 3D world is presenting.',
      next: topPhase
        ? `If you came here for performance, that is the only legal first target.`
        : 'No phase ranking was available; enable a headed witness run before tuning.',
      facts,
    };
  }

  if (simDelta >= 1 && last.hasPos && posDelta < 0.05 && last.speed < 0.05 && last.mode === 'flight') {
    return {
      ok: null,
      kind: 'body-idle',
      headline: 'The clock is running but the ship is not moving. Could be no thrust, or a stuck body.',
      next: 'If the player was holding thrust, the body is stuck. If not, this is idle flight.',
      facts,
    };
  }

  if (simDelta >= 0.5 && frameDelta >= 8 && !pictureLive && hashes.length < 2 && !rendererObserved) {
    return {
      ok: null,
      kind: 'inconclusive',
      headline: 'The sim loop is running, but this sample never saw GPU frames or canvas pixels.',
      next: 'Run the headed runtime-witness probe. A Node/unit sample cannot prove the picture is alive.',
      facts,
    };
  }

  return {
    ok: null,
    kind: 'inconclusive',
    headline: 'Runtime samples disagree with a clean presenting / frozen split.',
    next: 'Read the facts. Do not guess from source.',
    facts,
  };
}

/**
 * One line: bytes the presentation fence packed per commit, reduced to p50/p95 over the
 * sample window. 0-valued samples (no pack yet) are excluded so a boot window does not
 * read as a zero-byte frame.
 */
function formatFenceBytesLine(samples) {
  const values = (Array.isArray(samples) ? samples : [])
    .map((row) => finite(row?.fenceBytesPacked))
    .filter((bytes) => bytes > 0)
    .sort((a, b) => a - b);
  if (values.length === 0) return '- packed snapshot bytes/frame: n/a';
  const pick = (q) => values[Math.min(values.length - 1, Math.max(0, Math.ceil(q * values.length) - 1))];
  const lastValue = finite(samples[samples.length - 1]?.fenceBytesPacked);
  return `- packed snapshot bytes/frame: p50 ${pick(0.5)} / p95 ${pick(0.95)} / last ${lastValue} (n ${values.length})`;
}

/**
 * One line: cumulative spawn-authority counters (limited clamps vs critical deferrals) plus the
 * delta accumulated across the sample window — a dense scene reads non-zero limited while the
 * critical line stays at zero, exactly the asymmetry MACH-06 wants agents to see.
 */
function formatSpawnWitnessLine(samples) {
  const rows = Array.isArray(samples) ? samples : [];
  const first = rows[0] || null;
  const last = rows[rows.length - 1] || null;
  const limited = finite(last?.worldSpawnLimited);
  const critical = finite(last?.worldSpawnCriticalDeferred);
  const limitedDelta = limited - finite(first?.worldSpawnLimited);
  const criticalDelta = critical - finite(first?.worldSpawnCriticalDeferred);
  return `- world spawn limited ${limited} (+${limitedDelta}) / critical deferred ${critical} (+${criticalDelta})`;
}

/**
 * One line: live geometry roots still pending on the admission queue (state.render.geometryPending
 * published from the queue's own stats) plus the window delta — an arrival reads it falling to 0
 * instead of a per-mesh flag (MACH-07).
 */
function formatGeometryPendingLine(samples) {
  const rows = Array.isArray(samples) ? samples : [];
  const first = rows[0] || null;
  const last = rows[rows.length - 1] || null;
  const pending = finite(last?.geometryPending);
  const pendingDelta = pending - finite(first?.geometryPending);
  const signed = pendingDelta >= 0 ? `+${pendingDelta}` : String(pendingDelta);
  return `- geometry roots pending ${pending} (${signed} in window)`;
}

/**
 * One line: live field, tether, and traffic counts from the latest runtime sample (MACH-10).
 */
function formatLiveCountsLine(samples) {
  const last = Array.isArray(samples) ? samples[samples.length - 1] : null;
  const fields = finite(last?.fieldCount);
  const tethers = finite(last?.tetherCount);
  const traffic = finite(last?.trafficCount);
  return `- live field, tether and traffic counts: fields ${fields} | tethers ${tethers} | traffic ${traffic}`;
}

function formatPresentedHoldLine(presented) {
  if (!presented || typeof presented !== 'object') return null;
  const ms = (value) => (Number.isFinite(Number(value)) ? `${Math.round(Number(value))} ms` : 'n/a');
  return `- presented hold: max gap ${ms(presented.maxGapMs)}`
    + ` | gaps >=100 ms ${presented.gapsOver100 ?? 'n/a'}`
    + ` | max repeated-moment hold ${ms(presented.maxHeldMs)}`;
}

/** Picture contract: native buffer, post route, relief and the authored tiers, in one block. */
function rasterSize(width, height) {
  return width != null && height != null ? `${width}×${height}` : 'unobserved';
}

function formatPictureLines(picture, worldRaster) {
  if (!worldRaster && (!picture || typeof picture !== 'object')) return [];
  const lines = ['', '## Picture contract'];
  if (worldRaster) {
    const { resolution, expectedWidth, expectedHeight, bufferWidth, bufferHeight, sceneWidth, sceneHeight, matches } = worldRaster;
    const label = resolution === 'native' ? 'Native' : `${resolution}p`;
    const status = matches === true ? 'matched' : matches === false ? 'mismatch' : 'unobserved';
    lines.push(`- selected ${label} (${rasterSize(expectedWidth, expectedHeight)}) | canvas ${rasterSize(bufferWidth, bufferHeight)} | scene ${rasterSize(sceneWidth, sceneHeight)} | ${status}`);
  }
  if (!picture || typeof picture !== 'object') return lines;
  const num = (value, digits = 2) => (Number.isFinite(Number(value))
    ? Number(value).toFixed(digits) : 'n/a');
  const buffer = picture.bufferWidth != null && picture.bufferHeight != null
    ? `${picture.bufferWidth}x${picture.bufferHeight}` : 'n/a';
  const css = picture.cssWidth != null && picture.cssHeight != null
    ? `${picture.cssWidth}x${picture.cssHeight} @${num(picture.devicePixelRatio)}dpr` : 'n/a';
  const contentNative = picture.contentNative === true
    || (picture.contentNative == null
      && Number(picture.effectiveSceneScale) >= 0.999
      && picture.casSharpenActive !== true);
  const contentDetail = contentNative
    ? '1:1'
    : `NOT 1:1 (scene ${num(picture.effectiveSceneScale)}, content ${num(picture.contentScale)}`
      + `, CAS ${picture.casSharpenActive === true ? 'sharpen' : 'off'})`;
  return [
    ...lines,
    `- ${worldRaster ? 'native to display' : 'native'}: ${picture.native === true ? 'yes' : picture.native === false ? 'NO' : 'n/a'}`
      + ` (buffer ${buffer}, css ${css}, ratio ${num(picture.pixelRatio)})`,
    `- content: ${contentDetail}`,
    `- raster: renderScale ${num(picture.renderScale)} | dynRes ${num(picture.dynResScale)}`
      + ` | hitchRelief ${picture.hitchReliefLevel ?? 0} | contentScale ${num(picture.contentScale)}`
      + ` | effective ${num(picture.effectiveSceneScale)}`,
    `- post: ${picture.activePath || 'n/a'} | bloom ${picture.bloomEnabledLive === true ? 'on' : picture.bloomSelected === true ? 'on' : 'off'}`
      + ` (levels ${picture.bloomLevelsLive ?? picture.bloomLevels ?? 'n/a'}, strength ${num(picture.bloomStrength)})`
      + ` | postFx ${picture.postFxActive === true ? 'on' : 'off'}`
      + ` | CAS ${picture.casSharpenActive === true ? 'sharpen' : (picture.casReconstruction || 'off')}`,
    `- authored tiers: particles ${picture.particleQuality || 'n/a'} | sky ${picture.skyTier || 'n/a'}`
      + ` | sharpen ${picture.sharpen === true} | cap ${picture.frameCap ?? 'n/a'}`,
  ];
}

/** Worker-lane truth: a rare apply block or freeze episode that frame counters cannot see. */
function formatLaneLines(lane) {
  if (!lane || typeof lane !== 'object') return [];
  const ms = (value) => (Number.isFinite(Number(value)) ? `${Number(value).toFixed(1)} ms` : 'n/a');
  const worst = lane.worstReplyWork && typeof lane.worstReplyWork === 'object'
    ? lane.worstReplyWork : null;
  const work = worst || (lane.lastReplyWork && typeof lane.lastReplyWork === 'object'
    ? lane.lastReplyWork : null);
  const workLine = Number.isFinite(work?.ringRecords)
    ? ` | worst drain ${ms(work.applyMs)} over ${work.replies} replies and ${work.ringRecords} ring records`
    : work ? ` | ${worst ? 'worst' : 'last'} reply fold ${ms(work.applyFoldMs)}`
      + ` reconcile ${ms(work.applyReconcileMs)}`
      + ` events ${ms(work.applyEventsMs)}`
      + (Number.isFinite(Number(worst?.applyMs)) ? ` total ${ms(worst.applyMs)}` : '')
    : '';
  const slowEvents = Array.isArray(lane.slowEvents) ? lane.slowEvents.slice(-3) : [];
  const slowApply = Array.isArray(lane.slowApplies) && lane.slowApplies.length
    ? lane.slowApplies[lane.slowApplies.length - 1] : null;
  const slowApplyTypes = slowApply && slowApply.eventTypes
    ? Object.entries(slowApply.eventTypes).sort((a, b) => b[1] - a[1]).slice(0, 4)
      .map(([type, count]) => `${type}x${count}`).join(', ')
    : '';
  const slowLine = slowEvents.length
    ? slowEvents.map((event) => `${event?.t || '?'} ${ms(event?.ms)}`).join(' | ')
    : 'none';
  return [
    '',
    '## Worker lane',
    `- apply max: ${ms(lane.workerApplyMaxMs)} | over 100 ms: ${lane.appliesOver100ms ?? 0}`
      + ` | since last reply: ${ms(lane.msSinceLastAppliedReply)}`,
    `- freeze active: ${lane.freezeActive === true} | command in flight: ${ms(lane.commandInFlightWallMs)}`
      + ` | replies: ${lane.replyCount ?? 'n/a'}${workLine}`,
    `- slow events (>=8 ms replay): ${slowLine}`
      + (slowApplyTypes
        ? ` | slow reply events${slowApply?.mode ? ` (${slowApply.mode})` : ''}: ${slowApplyTypes}`
        : ''),
  ];
}

export function formatRuntimeWitnessReport({
  verdict,
  samples = [],
  canvasHashes = [],
  consoleHits = [],
  pageErrors = [],
  gpu = null,
  hitchAttribution = null,
} = {}) {
  const last = samples[samples.length - 1] || null;
  const costs = last?.costs || [];
  const lines = [
    '# Runtime witness',
    '',
    `Verdict: ${verdict?.kind || 'unknown'}`,
    verdict?.headline || '',
    '',
    `Next: ${verdict?.next || ''}`,
    '',
    '## Live',
    `- mode: ${last?.mode ?? 'n/a'}`,
    `- simTime: ${last ? finite(last.simTime).toFixed(2) : 'n/a'}`,
    `- clockScale: ${last?.clockScale ?? 'n/a'}`,
    `- lifecycle: ${last?.lifecycle ?? 'n/a'}`,
    `- suspended: ${last?.suspended === true}`,
    `- documentHidden: ${last?.documentHidden === true}`,
    `- contextLost: ${last?.contextLost === true}`,
    `- executedFrames: ${last?.executedFrames ?? 'n/a'}`,
    `- rendererFrame: ${last?.rendererFrame ?? 'n/a'}`,
    `- successful world submissions: ${last?.worldSubmissionsObserved ? last.worldSubmittedFrames : 'unobserved'} (CPU submit, display scanout unmeasured)`,
    `- drawCalls: ${last?.drawCalls ?? 'n/a'}`,
    `- lastFrameError: ${last?.lastFrameError || 'none'}`,
    `- gpu: ${gpu ? `${gpu.renderer || '?'} (tier ${gpu.tier ?? '?'})` : 'n/a'}`,
    formatFenceBytesLine(samples),
    formatSpawnWitnessLine(samples),
    formatGeometryPendingLine(samples),
    formatLiveCountsLine(samples),
    ...(formatPresentedHoldLine(last?.presented) ? [formatPresentedHoldLine(last?.presented)] : []),
    ...formatPictureLines(last?.picture, last?.worldRaster),
    ...formatLaneLines(last?.lane),
    '',
    '## Where the last frames went (ms)',
  ];
  if (costs.length === 0) {
    lines.push('- no phase ranking (perf runtime did not report)');
  } else {
    for (const row of costs) {
      lines.push(`- ${row.name}: p95 ${row.p95.toFixed(1)} / avg ${row.avg.toFixed(1)} / max ${row.max.toFixed(1)}`);
    }
  }
  lines.push('', '## Sample deltas (tail)');
  const facts = verdict?.facts || {};
  lines.push(`- simDelta: ${finite(facts.simDelta).toFixed(2)}`);
  lines.push(`- executedFrames delta: ${finite(facts.frameDelta).toFixed(0)}`);
  lines.push(`- rendererFrame delta: ${finite(facts.rendererFrameDelta).toFixed(0)}`);
  if (facts.worldSubmissionDelta != null) lines.push(`- world submission delta: ${facts.worldSubmissionDelta}`);
  lines.push(`- hitch samples: ${facts.hitchCount ?? 0}`);
  lines.push(`- canvas hashes: ${canvasHashes.length} unique ${new Set(canvasHashes.filter(Boolean)).size}`);
  if (pageErrors.length) {
    lines.push('', '## Page errors', ...pageErrors.slice(-8).map((line) => `- ${line}`));
  }
  if (consoleHits.length) {
    lines.push('', '## Console (loop/GPU)', ...consoleHits.slice(-12).map((line) => `- ${line}`));
  }
  if (hitchAttribution && typeof hitchAttribution === 'object') {
    const namedCounts = formatNamedCounts(hitchAttribution.counts, '; ');
    lines.push(
      '',
      '## Live hitch attribution (PQ-129.02)',
      `- owner counts: ${namedCounts || 'none'}`,
      ...formatHitchAttributionDetailLines(hitchAttribution),
    );
  }
  lines.push('');
  return lines.join('\n');
}

export function createRuntimeWitness({ nowMs = () => Date.now(), readSample, readCamera } = {}) {
  const ring = Array.from({ length: RUNTIME_WITNESS_RING }, () => emptySample());
  let count = 0;
  let head = 0;
  let lastWriteMs = -Infinity;
  const scratch = emptySample();

  // Explicit probe call only: never part of the 1 Hz ring or frame observation.
  function cameraSnapshot() {
    if (typeof readCamera !== 'function') return { available: false, reason: 'camera-reader-unavailable' };
    try {
      const value = readCamera();
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid camera facts');
      // Defensive plain-copy boundary: expose neither live objects nor callback handles.
      return JSON.parse(JSON.stringify(value));
    } catch { return { available: false, reason: 'camera-reader-failed' }; }
  }

  function snapshot() {
    if (typeof readSample === 'function') {
      const live = readSample(scratch);
      return copySample(emptySample(), live);
    }
    if (count === 0) return emptySample();
    const index = (head - 1 + RUNTIME_WITNESS_RING) % RUNTIME_WITNESS_RING;
    return copySample(emptySample(), ring[index]);
  }

  function observe(state, extras = {}) {
    const wall = finite(extras.wallMs, nowMs());
    // The frame-ring pump is the regular caller. A beat that lands a little early (a late frame
    // followed by a prompt one) still counts, so a sample is never skipped into a 2 s gap.
    if (wall - lastWriteMs < RUNTIME_WITNESS_PERIOD_MS * 0.9) return null;
    lastWriteMs = wall;
    const collected = typeof readSample === 'function'
      ? readSample(ring[head])
      : collectRuntimeWitnessSample(state, { ...extras, into: ring[head] }, wall);
    if (collected !== ring[head]) copySample(ring[head], collected);
    head = (head + 1) % RUNTIME_WITNESS_RING;
    if (count < RUNTIME_WITNESS_RING) count += 1;
    return ring[(head - 1 + RUNTIME_WITNESS_RING) % RUNTIME_WITNESS_RING];
  }

  function recent() {
    const out = [];
    for (let i = 0; i < count; i += 1) {
      const index = (head - count + i + RUNTIME_WITNESS_RING) % RUNTIME_WITNESS_RING;
      out.push(copySample(emptySample(), ring[index]));
    }
    return out;
  }

  function verdict(extra = {}) {
    return classifyRuntimeWitness(recent(), extra);
  }

  function explain(extra = {}) {
    return formatRuntimeWitnessReport({
      verdict: verdict(extra),
      samples: recent(),
      ...extra,
    });
  }

  // The witness cadence rides the presentation host's frame-sample ring: the host pumps this
  // subscription after each pushed row and `tick` (the 1 Hz observe call) runs while frames
  // flow; observe() itself gates to the witness period. No private interval clock — a stall
  // with no frames leaves a visible gap in the ring columns, which recent()/verdict() report.
  function attachFrameRing(ring, tick) {
    if (!ring || typeof ring.subscribe !== 'function' || typeof ring.readSince !== 'function'
      || typeof tick !== 'function') return () => {};
    let cursor = Number.isFinite(ring.seq) ? ring.seq : 0;
    return ring.subscribe(() => {
      const before = cursor;
      cursor = ring.readSince(cursor, () => {}).cursor;
      if (cursor !== before) {
        try { tick(); } catch (_) { /* witness must never kill the game */ }
      }
    });
  }

  function stop() {}

  return {
    schema: RUNTIME_WITNESS_SCHEMA,
    snapshot,
    cameraSnapshot,
    observe,
    recent,
    verdict,
    explain,
    attachFrameRing,
    stop,
  };
}

// Inert 1 Hz flight recorder for player bundles (SF_DEV=false): no ring subscription,
// no clock, no window hook — the probe surface is absent, never sampled.
export function createInertRuntimeWitness() {
  return {
    schema: RUNTIME_WITNESS_SCHEMA,
    snapshot: () => null,
    cameraSnapshot: () => ({ available: false, reason: 'dev-only' }),
    observe: () => null,
    recent: () => [],
    verdict: () => ({}),
    explain: () => '',
    attachFrameRing: () => () => {},
    stop() {},
  };
}
