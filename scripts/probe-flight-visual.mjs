// Exercise the actual flight controls and the frame the player sees. Physics resets,
// game mode changes and scene surgery on the page cannot control a worker-owned ship.
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { collectPageIssues, summarizeIssues } from './lib/browser-issues.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { withPlaywrightDeadline } from './lib/playwrightCspPolling.mjs';
import { finalizeVisualProbeResources } from './lib/visualProbeCleanup.mjs';
import { acquireVisualProbeServer } from './lib/visualProbeServer.mjs';
import { launchVisualBrowser, openVisualFlight } from './lib/visualProbeFlight.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const viewports = [
  { name: 'desktop', width: 1280, height: 720, deviceScaleFactor: 1 },
  { name: 'mobile', width: 390, height: 844, deviceScaleFactor: 2, isMobile: true },
];

// The worker advances at 60 fixed ticks/s even when a software draw takes several
// seconds. Pace playback through the game's clock service, then record the frames
// between real keyboard events. Never reset the pilot or synthesize a response.
export async function observeFlightControls() {
  const { bus, timeEffects } = window.SF;
  const source = 'probe:flight-controls';
  const nextDraw = () => new Promise(resolve => requestAnimationFrame(resolve));
  const start = await nextDraw();
  const first = window.SF.state.render.worldSubmittedFrames;
  let end;
  do { end = await nextDraw(); } while (window.SF.state.render.worldSubmittedFrames <= first);
  const drawMs = end - start;
  // Aim for six ticks per slow frame. Leave ordinary frame rates at full speed.
  const scale = Math.min(1, Math.max(0.03, 100 / Math.max(1, drawMs)));
  if (scale < 1) timeEffects.set(source, { scale });
  let frame, edge, burn;
  const frames = [];
  function snapshot() {
    const state = window.SF.state;
    const p = state.entities.get(state.playerId);
    if (!p?.alive || state.mode !== 'flight') throw new Error('Lost live flight while measuring controls');
    const { x, z } = p.vel;
    if (burn && p.id === edge.before.player && state.tick > edge.before.tick) {
      if (p.flags?.boosting) burn.started = true;
      if (burn.started && Number.isFinite(p.boost?.energy)) burn.minEnergy = Math.min(burn.minEnergy, p.boost.energy);
    }
    return {
      player: p.id, frame: state.render.worldSubmittedFrames, tick: state.tick, scale: state.timeScale,
      x: p.pos.x, z: p.pos.z, rot: p.rot, bank: p.bank, angVel: p.angVel,
      hullRotX: (p.mesh || p.view?.root)?.userData?.hull?.rotation.x,
      speed: Math.hypot(x, z), forward: x * Math.cos(p.rot) + z * Math.sin(p.rot),
      lateral: -x * Math.sin(p.rot) + z * Math.cos(p.rot), boosting: p.flags?.boosting === true,
      energy: p.boost?.energy, burn: burn && { ...burn },
    };
  }
  const key = event => {
    if (!event.isTrusted || event.repeat) return;
    burn = undefined;
    edge = { code: event.code, down: event.type === 'keydown', before: snapshot() };
    if (edge.down && edge.code === 'ShiftLeft') burn = { started: false, minEnergy: edge.before.energy };
    // Reverse has to cancel the remaining boost momentum before crossing zero.
    // Unlike the turn and burn, this sustained response can span many ticks per draw.
    if (edge.down && edge.code === 'KeyS' && scale < 0.125) timeEffects.set(source, { scale: 0.125 });
    frames.length = 0;
  };
  const started = ({ shipId }) => {
    if (burn && shipId === edge.before.player) burn.started = true;
  };
  const record = () => {
    const current = snapshot();
    if (current.frame !== frames.at(-1)?.frame) frames.push(current);
    return current;
  };
  const watch = () => {
    if (edge && frames.length < 120) record();
    frame = requestAnimationFrame(watch);
  };
  window.addEventListener('keydown', key, true);
  window.addEventListener('keyup', key, true);
  bus.on('ship:boostStart', started);
  frame = requestAnimationFrame(watch);
  return {
    read() { return { edge, current: record(), frames: frames.splice(0), drawMs, scale }; },
    stop() {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('keyup', key, true);
      bus.off('ship:boostStart', started);
      timeEffects.clear(source);
    },
  };
}

const turn = (before, after) => Math.atan2(Math.sin(after.rot - before.rot), Math.cos(after.rot - before.rot));
export function flightResponse(stage, before, after) {
  if (before.player !== after.player || !(after.frame > before.frame && after.tick > before.tick)) return false;
  switch (stage) {
    case 'right': return after.bank > 0 && after.hullRotX > 0 && turn(before, after) > 0.01;
    case 'left': return after.bank < 0 && after.hullRotX < 0 && turn(before, after) < -0.01;
    case 'release': return Math.abs(after.angVel) < 0.02;
    case 'settled': return after.tick >= before.tick + 12 && Math.abs(after.angVel) < 0.02
      && Math.abs(turn(before, after)) < 0.16;
    case 'strafe': return after.lateral > before.lateral + 1 && Math.abs(turn(before, after)) < 0.08;
    // At the cruise cap, throttle redirects a strafe without increasing total speed.
    case 'throttle': return after.forward > Math.max(18, before.forward + 1)
      && Math.hypot(after.x - before.x, after.z - before.z) > 1;
    // The press kicks the dash and charges its cost. The hold sustains boost.
    case 'boost': return (after.boosting || after.burn?.started === true)
      && after.speed > Math.max(55, before.speed + 8)
      && (after.burn?.minEnergy ?? after.energy) < before.energy - 10;
    case 'brake': return after.speed < before.speed * 0.78 && !after.boosting;
    case 'reverse': return after.forward < -1;
    default: throw new Error(`Unknown flight response: ${stage}`);
  }
}

export async function exerciseControls(page, log, timeoutMs = 30_000) {
  const observer = await page.evaluateHandle(observeFlightControls);
  const read = () => observer.evaluate(handle => handle.read());
  try {
    const { current: initial, drawMs, scale } = await read();
    log(`control playback ${Math.round(drawMs)}ms/frame at ${scale.toFixed(3)}x`);
    const samples = { initial };
    const expect = async (key, stage, label = stage, settledFrom) => {
      log(label);
      const deadline = Date.now() + timeoutMs;
      let observed;
      do {
        observed = await read();
        const { edge, frames } = observed;
        const down = stage !== 'release' && stage !== 'settled';
        if (edge?.code === key && edge.down === down && edge.before.player === initial.player) {
          const sample = frames.find(after => flightResponse(stage, settledFrom || edge.before, after));
          if (sample) {
            samples[label] = sample;
            return sample;
          }
        }
        await page.waitForTimeout(50);
      } while (Date.now() < deadline);
      throw new Error(`No ${label} response: ${JSON.stringify({ edge: observed.edge, after: observed.current })}`);
    };
    const held = async (key, stage, next) => {
      await page.keyboard.down(key);
      try {
        await expect(key, stage);
        if (next) await next();
      } finally { await page.keyboard.up(key); }
    };
    for (const [key, direction] of [['KeyD', 'right'], ['KeyA', 'left']]) {
      await held(key, direction);
      const released = await expect(key, 'release', direction + 'Release');
      await expect(key, 'settled', direction + 'Settled', released);
    }
    await held('Period', 'strafe');
    await held('KeyW', 'throttle', () => held('ShiftLeft', 'boost'));
    await held('KeyX', 'brake');
    await held('KeyS', 'reverse');
    return samples;
  } finally {
    await observer.evaluate(handle => handle.stop());
    await observer.dispose();
  }
}

export async function readFlightFrame() {
  // Read the CSS clip and admission in one page task, even on slow software GL.
  const canvas = document.getElementById('gl-canvas');
  if (!canvas?.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      || !canvas.width || !canvas.height) throw new Error('flight canvas must be visible');
  const box = canvas.getBoundingClientRect();
  const x = Math.max(0, Math.floor(box.left));
  const y = Math.max(0, Math.floor(box.top));
  const width = Math.min(window.innerWidth, Math.ceil(box.right)) - x;
  const height = Math.min(window.innerHeight, Math.ceil(box.bottom)) - y;
  if (!(width > 0 && height > 0)) throw new Error('flight canvas outside viewport');
  const { state, registry } = window.SF;
  const { render } = state;
  const session = render.loadSession;
  const requirement = session?.requirement;
  const progress = requirement?.snapshot();
  const picture = session?.picture;
  const plan = picture?.plan;
  const observation = picture?.firstDrawObservation;
  const frame = progress?.submitted?.frame;
  // Adventure seals an exact plan. Its requirement owns the completed composition
  // and the matching world submission, including the arrival and context epoch.
  const current = progress?.ownerSession === session && requirement?.isCurrent() && requirement.matchesKey({
    generation: render.admissionRunGeneration ?? null,
    arrival: state.world?.currentSectorId ?? null,
    contextEpoch: state.contextRestoreSeq ?? null,
  });
  const settled = !!(current && progress.kind === 'ready' && progress.requiredUnits > 0
    && plan?.complete && plan.firstPlayablePipelineSet?.complete && picture.receipt?.plan === plan);
  const observed = observation?.complete === true && observation.draws?.length > 0;
  let validation = picture?.validation;
  // On software GL the renderer may still be slicing attribution across paints.
  // Validate its immutable first draw without publishing or advancing that work.
  if (!validation && settled && observed && picture.diagnosticsDeferred) {
    const owner = registry.get('render');
    const before = observation.before.currentCounts;
    const after = observation.currentCounts;
    const delta = { programs: after.programs - before.programs, geometries: after.geometries - before.geometries };
    let lateAdmissions;
    if (delta.programs > 0 || delta.geometries > 0) {
      const { describeOpeningAdmissionIdentityDelta } = await import(new URL('/src/render/residencyManager.js', window.location.href));
      lateAdmissions = describeOpeningAdmissionIdentityDelta(picture.firstDrawIdentity, owner.renderer, owner.scene, plan, { observation });
    }
    validation = picture.validation ?? owner._validateOpeningDraw(owner.renderer, picture, observation, { delta, lateAdmissions });
  }
  const count = rows => Array.isArray(rows) ? rows.length : null;
  const missingProgramBindings = count(validation?.missingProgramBindings);
  const uncaptured = count(validation?.uncaptured);
  // The frame can fail for hundreds of resources. Keep the direction, category
  // and a few IDs, without cloning the scene or the full shader keys into CI.
  const resourceGaps = {};
  if (uncaptured) {
    for (const field of ['ProgramKeys', 'GeometryBufferIds', 'TextureIds', 'ShadowResourceIds']) {
      for (const side of ['missing', 'uncaptured']) {
        const ids = validation[side + field];
        if (ids?.length) resourceGaps[side + field] = {
          count: ids.length, sample: ids.slice(0, 3).map(id => String(id).slice(0, 96)),
        };
      }
    }
  }
  // Match resource UUIDs to the actual first draw, before motion or pooling
  // changes what those objects are called or which geometry they carry.
  const geometryOwners = [];
  for (const id of validation?.uncapturedGeometryBufferIds?.slice(0, 8) ?? []) {
    const draw = observation?.draws?.find(row => row.geometryId === id);
    if (!draw) continue;
    const prior = picture.firstDrawIdentity?.objects?.get(draw.object);
    const leaf = plan?.drawLeaves?.[plan.compileSubjects?.indexOf(draw.object)];
    geometryOwners.push({ id, root: draw.root, object: draw.objectName, type: draw.object?.type,
      material: draw.materialName, materialType: draw.materialType,
      inScene: !!prior, priorGeometry: prior?.geometry?.uuid, planned: !!leaf,
      camera: draw.cameraType, poolCandidate: draw.poolCandidate, resolving: draw.resolving,
      planRoot: leaf?.rootId, plannedGeometry: leaf?.geometryBufferId });
  }
  const reason = validation?.reason ?? (
    !settled ? 'opening-plan-not-ready'
    : !observed ? 'missing-first-draw-observation'
    : !validation ? 'missing-first-draw-validation'
    : missingProgramBindings !== 0 || uncaptured !== 0 ? 'incomplete-first-draw-bindings'
    : null);
  return {
    clip: { x, y, width, height },
    submitted: !!(settled && observed && frame > 0 && frame <= render.worldSubmittedFrames
      && session === render.loadSession && validation?.ok === true && !reason),
    frame, reason, observed, verdict: progress?.kind, missingProgramBindings, uncaptured, resourceGaps, geometryOwners,
    firstPlayableFrameAt: session?.paint?.firstPlayableFrameAt,
    holdsSim: session?.veil?.holdsSim !== false,
    settled, pending: progress ? progress.requiredUnits - progress.completedUnits : null,
  };
}

// The canvas is already laid out. Capture that compositor surface directly
// instead of blocking on more main-thread layout and font round trips.
export async function captureFlightCanvas(page, clip) {
  return withPlaywrightDeadline(60_000, () => new Error('Flight canvas capture exceeded 60s'), async () => {
    const session = await page.context().newCDPSession(page);
    try {
      const { data } = await session.send('Page.captureScreenshot', {
        format: 'png', fromSurface: true, captureBeyondViewport: false,
        clip: { ...clip, scale: 1 },
      });
      return Buffer.from(data, 'base64');
    } finally {
      await session.detach();
    }
  });
}

async function runViewport(browser, baseUrl, viewport, run, runs, options) {
  const { name, width, height, deviceScaleFactor, isMobile = false } = viewport;
  const started = performance.now();
  const log = step => {
    if (process.env.SF_PROBE_QUIET !== '1')
      console.error(`[flight-probe] ${run}/${runs} ${name} ${step} +${Math.round(performance.now() - started)}ms`);
  };
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor, isMobile });
  const observed = collectPageIssues(page, { includeWarnings: true, ignoreProbeWarnings: true });
  let admission;
  try {
    await openVisualFlight(page, baseUrl, { flightTimeout: options.flightTimeout, log });
    // Keep each control's 30 s limit. Slow CI keyboard round trips also count against the outer deadline.
    const samples = await withPlaywrightDeadline(180_000,
      () => new Error('Flight controls exceeded three minutes'), () => exerciseControls(page, log));
    log('canvas');
    const { clip, ...evidence } = await page.evaluate(readFlightFrame);
    admission = evidence;
    const shot = await captureFlightCanvas(page, clip);
    const pixels = samplePngPixels(shot);
    const issues = observed.issues.filter(issue => !isIgnorablePlatformShaderCompilerWarning(issue));
    const errors = observed.errorIssues();
    const warnings = issues.filter(issue => issue.type === 'warning');
    const checks = {
      canvasNonBlank: pixels.nonDark > 0 && pixels.maxLum > 45 && shot.length > 10_000,
      openingPostSubmitReady: admission.submitted,
      openingFirstPlayableReady: admission.firstPlayableFrameAt > 0 && !admission.holdsSim,
      openingCompositionSettled: admission.settled && admission.pending === 0,
      openingBindingsComplete: admission.missingProgramBindings === 0 && admission.uncaptured === 0,
      noPageErrors: !errors.length, noConsoleWarnings: !options.strictWarnings || !warnings.length,
    };
    let screenshot;
    if (options.writeShots) {
      const out = join(ROOT, '.devshots');
      await mkdir(out, { recursive: true });
      screenshot = join(out, `flight-probe-${name}${runs > 1 ? '-run' + run : ''}.png`);
      await writeFile(screenshot, shot);
    }
    return { run, viewport: name, ok: Object.values(checks).every(Boolean), checks, pixels, admission, screenshot,
      samples: options.compact ? undefined : samples, warnings: warnings.length,
      issues: summarizeIssues(options.includeWarnings ? issues : errors) };
  } catch (error) {
    return { run, viewport: name, ok: false, error: error.message, admission, issues: summarizeIssues(observed.issues.slice(-6)) };
  } finally {
    await page.close();
  }
}

export async function runFlightVisual() {
  const { chromium } = await loadPlaywright();
  const runs = readPositiveIntArg(['--clean-runs', '--runs'], 1);
  const strictWarnings = process.argv.includes('--strict-warnings');
  const options = {
    strictWarnings, writeShots: !process.argv.includes('--no-write'),
    includeWarnings: strictWarnings || process.argv.includes('--include-warning-details'),
    compact: runs > 1 || process.argv.includes('--compact-output'),
    flightTimeout: readPositiveIntArg(['--flight-timeout'], Number(process.env.SF_FLIGHT_VISUAL_FLIGHT_MS) || 180_000),
  };
  const server = await acquireVisualProbeServer({ explicitUrl: process.env.SF_PROBE_URL || '', root: ROOT });
  let browser;
  const results = [];
  try {
    browser = await launchVisualBrowser(chromium);
    for (let run = 1; run <= runs; run++) {
      // One foreground page at a time. A second page competes for the same software GPU.
      for (const viewport of viewports) {
        const result = await runViewport(browser, server.baseUrl, viewport, run, runs, options);
        results.push(result);
        if (!result.ok) console.error(`[flight-probe] ${viewport.name} failed`, result.error ?? result.checks);
      }
      if (results.some(result => !result.ok)) break;
    }
  } finally {
    await finalizeVisualProbeResources({ browser, server });
  }
  const ok = results.length === runs * viewports.length && results.every(result => result.ok);
  console.log(JSON.stringify({ ok, cleanRuns: runs, strictWarnings, results }, null, 2));
  if (!ok) process.exitCode = 1;
}

function isIgnorablePlatformShaderCompilerWarning(issue) {
  if (!issue || issue.type !== 'warning') return false;
  const text = String(issue.text || '');
  return /^THREE\.WebGLProgram: Program Info Log:/i.test(text)
    && /warning X(?:4000|4122):/i.test(text)
    && !/\b(?:ERROR|VALIDATE_STATUS false|LINK_STATUS false)\b/i.test(text);
}

function samplePngPixels(buffer) {
  const png = PNG.sync.read(buffer);
  let nonDark = 0;
  let maxLum = 0;
  let samples = 0;
  for (let yi = 0; yi < 12; yi++) {
    for (let xi = 0; xi < 12; xi++) {
      const x = Math.min(png.width - 1, Math.max(0, Math.floor((xi + 0.5) * png.width / 12)));
      const y = Math.min(png.height - 1, Math.max(0, Math.floor((yi + 0.5) * png.height / 12)));
      const offset = (png.width * y + x) * 4;
      const lum = png.data[offset] + png.data[offset + 1] + png.data[offset + 2];
      if (lum > 45) nonDark++;
      if (lum > maxLum) maxLum = lum;
      samples++;
    }
  }
  return { source: 'canvas-screenshot', width: png.width, height: png.height, samples, nonDark, maxLum, dataUrlLen: buffer.length };
}

function readPositiveIntArg(names, fallback) {
  for (const name of names) {
    const ix = process.argv.indexOf(name);
    const inline = process.argv.find((arg) => arg.startsWith(`${name}=`));
    const raw = ix >= 0 ? process.argv[ix + 1] : inline && inline.slice(name.length + 1);
    if (raw == null) continue;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1) {
      throw new RangeError(`${name} must be a positive integer`);
    }
    return n;
  }
  return fallback;
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] || '')).href) await runFlightVisual();
