// CX-005. Two ordinary Swarm starts, each isolated by the player probe's game lock.
// Measures trusted browser keydown to accepted world submission of a brighter nozzle.
// Compositor, display and physical-device delays are outside this clock.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { consumePageConditionValue, withPlaywrightDeadline } from './lib/playwrightCspPolling.mjs';

const WITNESS_KEY = '__SF_INPUT_LATENCY_WITNESS__';
const RESPONSE_TIMEOUT_MS = 400;

// Serialized by Playwright. Keep all page dependencies inside this function.
export function installInputLatencyWitness({ rate, key = '__SF_INPUT_LATENCY_WITNESS__', responseTimeoutMs = 400,
  waitForFirstPicture = false }) {
  const drawKey = '__SF_WORLD_DRAW_WITNESS__';
  const game = window.SF;
  const state = game?.state;
  const render = state?.render;
  const run = state?.run;
  const player = state?.entities?.get(state.playerId);
  const life = player?.occupantGeneration;
  const token = run?.retireToken;
  const admission = render?.admissionRunGeneration;
  const context = render?.presentedContextGeneration;
  const vfx = game?.registry?.get?.('vfx');
  const renderer = game?.registry?.get?.('render');
  if (window[key] || window[drawKey] != null) return 'draw-witness-in-use';
  if (state?.mode !== 'flight' || run?.ruleset !== 'swarm' || run.phase !== 'active'
      || !player?.alive || !Number.isSafeInteger(life) || !Number.isFinite(render?.loadSession?.paint?.firstPlayableFrameAt)
      || !Number.isSafeInteger(token) || !renderer || !vfx) return 'flight-not-ready';
  if (render.frameCap !== rate) return 'effective-frame-cap-mismatch';
  if (typeof SharedArrayBuffer !== 'function' || !Number.isFinite(performance.timeOrigin)) return 'worker-timing-unavailable';

  const intervals = [];
  const raster = render.readWorldRaster?.();
  const settings = {
    requestedFrameCap: state.settings?.video?.frameCap ?? null,
    effectiveFrameCap: render.frameCap,
    qualityPreset: state.settings?.video?.qualityPreset ?? null,
    resolution: state.settings?.video?.resolution ?? null,
    worldRaster: raster && { width: raster.width, height: raster.height, path: raster.path },
    gpu: render.gpu?.renderer ?? null,
    seed: run.seed ?? null,
    arenaId: run.arenaId ?? null,
    round: run.wave,
  };
  let lastFrame = -1;
  let lastDrawAt = null;
  let neutralDraws = 0;
  let neutralGlow = 0;
  let previousGlow = null;
  let lastAcceptedMoveZ = null;
  let lastTrustedKeyupAtMs = null;
  let held = false;
  let current = null;
  let interruption = null;
  let snapshot = null;
  let pendingDraw = null;
  let previousPicture = null;
  let pictureHeld = false;

  function ready() {
    return !held && neutralDraws >= 2 && performance.now() - lastDrawAt < 150;
  }

  function fail(reason) { interruption ??= reason; }

  function inspect() {
    if (window[drawKey] !== observe) fail('draw-witness-replaced');
    if (document.visibilityState !== 'visible') fail('page-hidden');
    const live = state.run;
    if (window.SF?.state !== state || state.render !== render || state.mode !== 'flight'
        || state.entities.get(state.playerId) !== player || player.occupantGeneration !== life
        || !player.alive || live?.phase !== 'active' || live.retireToken !== token
        || live.wave !== settings.round || live.arenaId !== settings.arenaId
        || render.admissionRunGeneration !== admission) fail('fight-changed');
    if (render.presentedContextGeneration !== context || render.contextRecovery?.pending
        || render.contextRecovery?.simPaused) fail('graphics-context-changed');
    if (render.frameCap !== rate) fail('effective-frame-cap-changed');
    if (document.getElementById('sf-focus-pause')) fail('focus-paused');
    if (render.loadSession?.veil?.holdsSim) fail('load-veil-held');
    if (state.ui?.screenStack?.length) fail('screen-open');
    if (!(state.timeScale > 0)) fail('simulation-paused');
    // The slow boot runner may poll between a stale picture and its replacement.
    // Never count a covered draw or use a baseline from before the hold.
    pictureHeld = !!document.getElementById('sf-world-hold');
    if (pictureHeld) {
      neutralDraws = 0;
      if (!waitForFirstPicture) fail('world-picture-held');
    }
    return interruption;
  }

  // The draw callback runs inside the renderer. Only the subsequent presentation
  // receipt proves that the host accepted this same worker picture.
  function observe(drawRender) {
    pendingDraw = drawRender === render ? { frame: render.worldSubmittedFrames, at: performance.now() } : null;
  }

  observe.dispatch = (commands, commandSequence, sentMs) => {
    if (current?.atMs == null || current.probe) return;
    const env = commands.find(({ t, p }) => t === 'dom' && p?.d?.type === 'keydown'
      && p.d.code === 'KeyW' && !p.d.repeat && !p.d.blocked
      && p.d.capturedAt === performance.timeOrigin + current.atMs);
    if (!env) return;
    // The scratch buffer belongs only to this measured envelope and never enters
    // the input descriptor, simulation state, replay, or regular worker protocol.
    current.probe = env.inputTiming = new Int32Array(new SharedArrayBuffer(12));
    current.route = { sequence: env.seq, commandSequence, lifecycle: env.run,
      dispatchDelayMs: sentMs - current.atMs };
  };

  const samePicture = (a, b) => a != null && b != null && a.epoch === b.epoch && a.sequence === b.sequence
    && a.lifecycleGeneration === b.lifecycleGeneration && a.coverageTick === b.coverageTick;

  observe.snapshot = (picture, generation) => {
    if (!picture || generation !== life || picture.playerId !== player.id || picture.admissionGeneration !== admission) {
      snapshot = null;
    } else if (!samePicture(picture, snapshot)) {
      // The shared reader reuses its header, so copy the identifiers at acceptance.
      snapshot = { ...picture, readAt: performance.now() };
    }
  };

  observe.submitted = receipt => {
    try {
      const draw = pendingDraw;
      pendingDraw = null;
      if (!draw || draw.frame !== render.worldSubmittedFrames || inspect() || pictureHeld || !samePicture(snapshot, receipt)) return;
      const { frame, at } = draw;
      if (!Number.isSafeInteger(frame) || frame <= lastFrame || receipt.playerId !== player.id
          || receipt.admissionGeneration !== admission) return;
      if (current?.atMs != null && samePicture(previousPicture, receipt)) current.repeatedPictures++;
      previousPicture = receipt;
      if (lastDrawAt !== null) intervals.push(at - lastDrawAt);
      lastDrawAt = at;
      lastFrame = frame;
      const moveZ = state.input?.moveZ;
      lastAcceptedMoveZ = Number.isFinite(moveZ) ? moveZ : null;
      const mesh = renderer._meshes?.get(player.id) ?? player.mesh;
      const meshLife = mesh?.userData?.presentationOccupantGeneration;
      if (!mesh?.visible || !mesh.parent || (meshLife != null && meshLife !== life)) {
        neutralDraws = 0;
        return;
      }
      const stream = vfx._energy?.plasmaStream ?? vfx._openingPlayerPlasma;
      if (!stream?._throat || !stream.group?.parent) {
        neutralDraws = 0;
        return;
      }
      const throat = stream._throat;
      const uniform = throat.material?.uniforms;
      const drive = uniform?.uDrive?.value;
      const glow = stream._owner === player && stream.group.visible && throat.visible && throat.count > 0
        && uniform?.uOpacity?.value > 0 && uniform?.uRadiance?.value > 0 && Number.isFinite(drive)
        ? drive : 0;
      const forward = lastAcceptedMoveZ > 0.05;
      const neutral = lastAcceptedMoveZ != null && Math.abs(lastAcceptedMoveZ) <= 0.05;
      // The chamber can retain heat after release. Establish neutrality from the applied
      // axis on two accepted frames and compare the next press against their actual glow.
      if (!held && neutral) {
        neutralGlow = neutralDraws === 0 ? glow : Math.max(previousGlow, glow);
        neutralDraws++;
      } else {
        neutralDraws = 0;
      }
      previousGlow = glow;
      if (current?.atMs != null && !current.result) {
        current.lastGlow = glow;
        current.maxGlow = Math.max(current.maxGlow ?? glow, glow);
        current.lastAcceptedFrame = frame;
        current.acceptedMoveZ = lastAcceptedMoveZ;
      }
      if (!held || !forward || current?.atMs == null || current.result || !current.baseline
          || frame <= current.baseline.frame || at < current.atMs || at - current.atMs > responseTimeoutMs) return;
      const { route, probe } = current;
      const firstTick = probe && Atomics.load(probe, 2);
      if (!firstTick || snapshot.lifecycleGeneration !== route.lifecycle || snapshot.coverageTick < firstTick
          || snapshot.epoch !== current.baseline.epoch || snapshot.sequence <= current.baseline.sequence) return;
      const arrived = Atomics.load(probe, 0) / 1000;
      const consumed = Atomics.load(probe, 1) / 1000;
      const committed = snapshot.timeOrigin - performance.timeOrigin + snapshot.monotonicMs;
      if (!Number.isFinite(committed) || committed < current.atMs + consumed) return;
      current.coveredTick ??= snapshot.coverageTick;
      // A moving ship or a residual jet alone cannot qualify. The submitted bell must
      // brighten beyond both preceding released frames while the new key is still held.
      if (glow < 0.025 || glow - current.baseline.glow < 0.025) return;
      current.result = {
        status: 'submitted', keydownAtMs: current.atMs, submittedAtMs: at,
        latencyMs: at - current.atMs, worldFrame: frame, baselineFrame: current.baseline.frame,
        baselineGlow: current.baseline.glow, submittedGlow: glow,
        route: { ...route, playerId: player.id, life, firstTick, coveredTick: current.coveredTick,
          pictureTick: snapshot.coverageTick, pictureSequence: snapshot.sequence,
          repeatedPictures: current.repeatedPictures, workerWaitMs: arrived - route.dispatchDelayMs,
          inputFoldMs: consumed - arrived, foldToPictureMs: committed - current.atMs - consumed,
          snapshotWaitMs: snapshot.readAt - committed, presentationMs: at - snapshot.readAt },
      };
    } catch (error) {
      fail(`observer-error: ${String(error?.message || error).slice(0, 160)}`);
    }
  };

  function keydown(event) {
    if (!event.isTrusted || event.repeat || event.code !== 'KeyW') return;
    if (current && current.atMs == null) {
      inspect();
      current.atMs = event.timeStamp;
      current.baseline = ready() ? { frame: lastFrame, glow: neutralGlow,
        epoch: previousPicture.epoch, sequence: previousPicture.sequence } : null;
    }
    held = true;
    neutralDraws = 0;
  }

  function keyup(event) {
    if (!event.isTrusted || event.code !== 'KeyW') return;
    held = false;
    lastTrustedKeyupAtMs = event.timeStamp;
    neutralDraws = 0;
  }

  const blur = () => fail('page-blurred');
  function close() {
    document.removeEventListener('keydown', keydown, true);
    document.removeEventListener('keyup', keyup, true);
    window.removeEventListener('blur', blur);
    if (window[drawKey] === observe) delete window[drawKey];
    if (window[key]?.close === close) delete window[key];
  }

  window[key] = {
    ready: () => inspect() || ready(),
    arm() {
      waitForFirstPicture = false;
      if (inspect()) return interruption;
      current = { atMs: null, baseline: null, result: null, repeatedPictures: 0 };
    },
    result: () => (inspect() ? { status: 'interrupted', reason: interruption } : current?.result),
    take() {
      let result = current?.result ?? null;
      if (!result && inspect()) result = { status: 'interrupted', reason: interruption };
      if (!result) {
        const missing = current?.atMs == null ? 'trusted-keydown-missing'
          : !current.baseline ? 'released-baseline-lost'
          : !current.probe ? 'input-not-dispatched'
          : !Atomics.load(current.probe, 2) ? 'input-not-consumed'
          : !current.coveredTick ? 'forward-picture-missing' : null;
        const saturated = !missing && current.baseline.glow >= 0.95
          && (current.maxGlow ?? 0) - current.baseline.glow < 0.025;
        result = {
          status: 'timeout', keydownAtMs: current?.atMs ?? null,
          route: current?.route ? { ...current.route, repeatedPictures: current.repeatedPictures } : null,
          reason: missing ?? (saturated ? 'saturated-nozzle-baseline' : 'no-brighter-nozzle-submission'),
          ...(current?.baseline ? {
            baselineFrame: current.baseline.frame,
            baselineGlow: current.baseline.glow,
            lastAcceptedFrame: current.lastAcceptedFrame ?? null,
            lastGlow: current.lastGlow ?? null,
            maxGlow: current.maxGlow ?? null,
            acceptedMoveZ: current.acceptedMoveZ ?? null,
          } : {}),
        };
      }
      current = null;
      return result;
    },
    finish() {
      waitForFirstPicture = false;
      inspect();
      const releaseBaseline = {
        keyHeld: held, lastTrustedKeyupAtMs, lastAcceptedMoveZ, neutralDraws,
        lastValidGlow: previousGlow, lastAcceptedDrawAgoMs: lastDrawAt === null ? null : performance.now() - lastDrawAt,
      };
      close();
      return { settings, intervals, interruption, releaseBaseline };
    },
    close,
  };
  window[drawKey] = observe;
  document.addEventListener('keydown', keydown, true);
  document.addEventListener('keyup', keyup, true);
  window.addEventListener('blur', blur);
  return 'armed';
}

export function summarizeInputLatency({ rate, requested, samples, intervals = [], interruption = null, settings = null,
  releaseBaseline = null }) {
  const submitted = samples.filter(row => row.status === 'submitted' && Number.isFinite(row.latencyMs) && row.latencyMs >= 0)
    .map(row => row.latencyMs).sort((a, b) => a - b);
  const gaps = intervals.filter(value => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  const percentile = (sorted, q, total = sorted.length) => sorted[Math.ceil(total * q) - 1] ?? null;
  // Timeouts and unsampled attempts occupy the tail rather than disappearing from percentiles.
  const medianMs = percentile(submitted, 0.50, requested);
  const p95Ms = percentile(submitted, 0.95, requested);
  const periodMs = 1000 / rate;
  const medianGapMs = percentile(gaps, 0.50);
  const observedHz = medianGapMs > 0 ? 1000 / medianGapMs : null;
  const cadenceQualified = observedHz !== null && Math.abs(observedHz - rate) <= rate * 0.1;
  return {
    boundary: 'trusted browser KeyW down to accepted world submission of a brighter player nozzle',
    rate, requested, attempted: samples.length, submitted: submitted.length,
    timeouts: samples.filter(row => row.status === 'timeout').length,
    missedEdges: samples.length - submitted.length,
    responseTimeoutMs: RESPONSE_TIMEOUT_MS,
    unattempted: Math.max(0, requested - samples.length), interruption, settings, releaseBaseline,
    medianMs, p95Ms, medianTargetMs: periodMs + 8, p95TargetMs: periodMs * 2,
    drawIntervals: { count: gaps.length, medianMs: medianGapMs, p95Ms: percentile(gaps, 0.95), observedHz },
    cadenceQualified,
    meetsTargets: !interruption && settings?.effectiveFrameCap === rate && cadenceQualified
      && submitted.length === requested && medianMs <= periodMs + 8 && p95Ms <= periodMs * 2,
    samples,
  };
}

export async function measureInputLatency(page, { rate, requested, timeout = value => value, waitForFirstPicture = false }) {
  const evaluate = (fn, arg = WITNESS_KEY) => withPlaywrightDeadline(timeout(3000),
    () => new Error('Latency witness did not respond'), () => page.evaluate(fn, arg));
  const armed = await evaluate(installInputLatencyWitness, {
    rate, key: WITNESS_KEY, responseTimeoutMs: RESPONSE_TIMEOUT_MS, waitForFirstPicture,
  });
  const samples = [];
  let interruption = armed === 'armed' ? null : armed;
  let evidence = null;
  const condition = (fn, ms) => page.waitForFunction(fn, WITNESS_KEY, { timeout: timeout(ms) }).then(consumePageConditionValue);
  if (armed === 'armed') {
    try {
      for (let attempt = 0; attempt < requested; attempt++) {
        const ready = await condition(key => window[key]?.ready(), 3000).catch(() => 'released-baseline-timeout');
        if (ready !== true) { interruption = String(ready); break; }
        const blocked = await evaluate(key => window[key].arm());
        if (blocked) { interruption = blocked; break; }
        try {
          await withPlaywrightDeadline(timeout(2000), () => new Error('KeyW down did not finish'), () => page.keyboard.down('KeyW'));
          await condition(key => window[key]?.result(), RESPONSE_TIMEOUT_MS).catch(() => null);
          const row = await evaluate(key => window[key].take());
          samples.push(row);
          if (row.status === 'interrupted') { interruption = row.reason; break; }
        } finally {
          await withPlaywrightDeadline(2000, () => new Error('KeyW up did not finish'), () => page.keyboard.up('KeyW'));
        }
      }
    } catch (error) {
      interruption = String(error?.message || error).slice(0, 160);
    } finally {
      evidence = await withPlaywrightDeadline(2000, () => new Error('Latency witness cleanup did not respond'),
        () => page.evaluate(key => window[key]?.finish(), WITNESS_KEY)).catch(() => null);
    }
  }
  if (interruption === 'released-baseline-timeout' && evidence?.interruption) interruption = evidence.interruption;
  return summarizeInputLatency({ rate, requested, samples, ...evidence,
    interruption: interruption ?? evidence?.interruption ?? (evidence ? null : 'witness-report-missing') });
}

// Reuse an open Swarm after the title proof has released W. One trusted edge
// locates a stall, but cannot qualify cadence or establish a percentile.
export async function traceSwarmInput(page) {
  try {
    const rate = await withPlaywrightDeadline(3000, () => new Error('frame-cap-timeout'),
      () => page.evaluate(() => window.SF?.state?.render?.frameCap));
    if (!Number.isFinite(rate)) return { status: 'unattempted', reason: 'frame-cap-unavailable' };
    const { samples, interruption } = await measureInputLatency(page, { rate, requested: 1, waitForFirstPicture: true });
    const edge = samples[0] ?? { status: 'unattempted', reason: interruption };
    return { rate, ...edge, interruption };
  } catch (error) {
    return { status: 'unavailable', reason: String(error?.message ?? error).slice(0, 160) };
  }
}

async function main(argv) {
  const { values } = parseArgs({ args: argv, options: {
    help: { type: 'boolean' }, rate: { type: 'string' }, samples: { type: 'string' },
    label: { type: 'string' }, root: { type: 'string' }, electron: { type: 'boolean' },
    'chromium-hardware': { type: 'boolean' }, 'chromium-software': { type: 'boolean' },
  } });
  if (values.help) {
    console.log('Usage: node scripts/measure-input-latency.mjs [--rate=30|60] [--samples=200] [--label=input-latency] [--root=.] [--chromium-hardware | --chromium-software | --electron]');
    console.log('Runs the ordinary Swarm launch at both frame caps by default and writes one play-route report per cap. Measures accepted submission.');
    return;
  }
  const rates = values.rate === undefined ? [30, 60] : [Number(values.rate)];
  const samples = Number(values.samples ?? 200);
  if (rates.some(rate => rate !== 30 && rate !== 60)) throw new Error('--rate must be 30 or 60');
  if (!Number.isInteger(samples) || samples < 1 || samples > 200) throw new Error('--samples must be an integer from 1 to 200');
  if (['electron', 'chromium-hardware', 'chromium-software'].filter(mode => values[mode]).length > 1) {
    throw new Error('Choose only one browser or desktop backend');
  }
  const probe = fileURLToPath(new URL('./probe-player-build.mjs', import.meta.url));
  for (const rate of rates) {
    const label = `${values.label ?? 'input-latency'}-${rate}`;
    const args = [probe, '--route-only', `--label=${label}`, `--input-latency-rate=${rate}`, `--input-latency-samples=${samples}`];
    if (values.root !== undefined) args.push(`--root=${values.root}`);
    for (const mode of ['electron', 'chromium-hardware', 'chromium-software']) if (values[mode]) args.push(`--${mode}`);
    const code = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, args, { stdio: 'inherit', windowsHide: true });
      child.once('error', reject);
      child.once('exit', resolve);
    });
    if (code !== 0) process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
