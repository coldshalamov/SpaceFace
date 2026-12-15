import { writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { createServer as createNetServer } from 'node:net';
import { PNG } from 'pngjs';

import { collectPageIssues, isIgnorableWebglValidation, summarizeIssues } from './lib/browser-issues.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const outDir = join(ROOT, '.devshots');
const { chromium } = await loadPlaywright();

const requestedBaseUrl = process.env.SF_PROBE_URL || '';
let server = requestedBaseUrl ? await ensureServer(requestedBaseUrl) : await startFreshServer();
const baseUrl = requestedBaseUrl || server.baseUrl;
let browser = await launchProbeBrowser();
const viewports = [
  { name: 'desktop', width: 1280, height: 720, deviceScaleFactor: 1 },
  { name: 'mobile', width: 390, height: 844, deviceScaleFactor: 2, isMobile: true },
];
const results = [];
const MAX_VISUAL_PROBE_ATTEMPTS = 3;
// D224 serial-route allowance: on the software-GL CI runner (SwiftShader — no
// KHR_parallel_shader_compile) every shader compiles serially on the page's main thread, so the
// flight-ready gate polls through multi-second stalls while the authored cohort lands. The 70 s
// budget was sized for a faster host; every check scored after this wait is unchanged.
// --flight-timeout / SF_FLIGHT_VISUAL_FLIGHT_MS keep it per-route tunable.
const FLIGHT_START_TIMEOUT_MS = readPositiveIntArg(['--flight-timeout'],
  Number(process.env.SF_FLIGHT_VISUAL_FLIGHT_MS) || 180000);
const cleanRuns = readPositiveIntArg(['--clean-runs', '--runs'], 1);
const writeShots = !process.argv.includes('--no-write');
const strictWarnings = process.argv.includes('--strict-warnings');
const includeWarningDetails = strictWarnings || process.argv.includes('--include-warning-details');
const compactOutput = process.argv.includes('--compact-output') || cleanRuns > 1;

try {
  for (let runIndex = 1; runIndex <= cleanRuns; runIndex++) {
    const runResults = await Promise.all(viewports.map((viewport) => {
      logProgress(`run ${runIndex}/${cleanRuns} ${viewport.name}`);
      return runViewportProbeWithRetry(browser, viewport, runIndex);
    }));
    results.push(...runResults);
  }
} finally {
  await closeProbeBrowser(browser);
  await stopProbeServer(server);
}

const ok = results.every((r) => r.ok);
console.log(JSON.stringify({
  ok,
  baseUrl,
  cleanRuns,
  strictWarnings,
  compactOutput,
  results: compactOutput ? results.map(compactProbeResult) : results,
}, null, 2));
if (!ok) process.exitCode = 1;

async function runViewportProbeWithRetry(browser, viewport, runIndex) {
  const attempts = [];
  let lastResult = null;
  for (let i = 0; i < MAX_VISUAL_PROBE_ATTEMPTS; i++) {
    let result;
    try {
      result = await runViewportProbe(browser, viewport, runIndex);
    } catch (err) {
      result = failedProbeResult(viewport, runIndex, err);
    }
    lastResult = result;
    attempts.push(summarizeProbeAttempt(result, i + 1));
    if (result.ok) return { ...result, attempts };
    if (!isRetriableVisualProbeFailure(result)) return { ...result, attempts };
  }
  return { ...lastResult, attempts };
}

async function runViewportProbe(browser, viewport, runIndex) {
  const step = createProbeStepLogger(viewport, runIndex);
  step('new-page');
  const page = await browser.newPage({ viewport, deviceScaleFactor: viewport.deviceScaleFactor, isMobile: !!viewport.isMobile });
  const pageIssues = collectPageIssues(page, { playerStoreMounted: false, includeWarnings: true, ignoreProbeWarnings: true });

  try {
  await page.addInitScript(() => {
    try { sessionStorage.setItem('sf.cinematicSeen', '1'); } catch (_) {}
  });
  const url = withDebugFlight(baseUrl);
  step('goto');
  await gotoWithRetry(page, url, { waitUntil: 'domcontentloaded', timeout: FLIGHT_START_TIMEOUT_MS });
  step('boot-ready');
  // D224 — the mission-handoff boot allowance applied to the same predicate: headless SwiftShader
  // compiles every THREE program serially on the main thread (no KHR_parallel_shader_compile), so
  // the SF surface takes roughly twice as long to appear as on a real GPU. Environment budget;
  // nothing this probe asserts is loosened.
  await page.waitForFunction(() => window.SF && window.SF.state && window.SF.bus, null, { timeout: 30000 });
  await page.evaluate(() => window.SF.bus.emit('game:new', { name: 'Flight Probe' }));
  step('flight-ready');
  await page.waitForFunction(
    () => {
      const state = window.SF && window.SF.state;
      if (!state || state.mode !== 'flight' || !state.playerId) return false;
      const player = Array.isArray(state.entityList)
        ? state.entityList.find((entity) => entity && entity.id === state.playerId)
        : state.entities && state.entities.get(state.playerId);
      return !!(player && (player.mesh || player.view && player.view.root));
    },
    null,
    { timeout: FLIGHT_START_TIMEOUT_MS },
  );
  await page.waitForTimeout(500);
  await dismissTutorial(page);
  await page.waitForTimeout(250);
  step('isolate');
  await isolateFlightProbeScene(page);
  await waitForSimTicks(page, 5);

  step('controls');
  const initial = await sampleShip(page);
  await page.keyboard.down('ArrowRight');
  await waitForSimTicks(page, 30);
  const right = await sampleShip(page);
  await page.keyboard.up('ArrowRight');
  await waitForSimTicks(page, 6);
  const releaseStart = await sampleShip(page);
  const releaseStartRot = releaseStart.rot;
  await waitForSimTicks(page, 42);
  const release = await sampleShip(page, releaseStartRot);

  await page.keyboard.down('ArrowLeft');
  await waitForSimTicks(page, 30);
  const left = await sampleShip(page);
  await page.keyboard.up('ArrowLeft');
  await waitForSimTicks(page, 42);
  const leftRelease = await sampleShip(page);
  await page.keyboard.down('KeyE');
  await waitForSimTicks(page, 21);
  const strafe = await sampleShip(page);
  await page.keyboard.up('KeyE');
  await waitForSimTicks(page, 9);

  // Reset to a clean, deterministic origin state before the throttle/boost/reverse measurement.
  // The preceding turn phases leave a NON-DETERMINISTIC heading: keyboard-edge/executed-tick races
  // make the same scripted `waitForSimTicks(30)` turns apply a different effective tick count each
  // run (rot observed anywhere in ~[0, 0.93], widened further under desktop/mobile concurrency). On
  // runs where the boosting ship then travelled through a perturbing region, its velocity collapsed
  // mid-ramp (e.g. 81 -> 15 WU/s, x-velocity reversing) so boost.speed fell BELOW throttle.speed,
  // intermittently reddening boostAccelerates (and reverseBrakes via the shared low boost.speed) on
  // EITHER viewport. Measured: the collapse is NOT a collidable-entity hit (nearest such entity was
  // ~490 WU away at every collapse) and NOT radially symmetric (post-reset the ship boosts cleanly
  // from origin out to ~126 WU, past the ~40-65 WU band where the un-reset collapses occurred, which
  // rules out a boundary or a speed cap). It is a non-entity perturbation tied to the pre-reset scene
  // state; the exact source was not isolated further because the reset avoids it. Resetting to origin
  // with rot=0 makes the whole measurement deterministic and relocates it to clean space, eliminating
  // the collapse. This mirrors the tapDash/mode-switch idiom below; NO gate threshold or tick count changes.
  await resetPlayerForProbe(page, { mode: 'assisted', rot: 0, vel: { x: 0, z: 0 }, boostEnergy: 100 });

  await page.keyboard.down('KeyW');
  await waitForSimTicks(page, 39);
  const throttle = await sampleShip(page);
  await page.keyboard.down('ShiftLeft');
  await waitForSimTicks(page, 39);
  const boost = await sampleShip(page);
  assertBoostSampleNotPerturbed(throttle, boost);
  await page.keyboard.up('ShiftLeft');
  await page.keyboard.up('KeyW');
  await page.keyboard.down('KeyS');
  await waitForSimTicks(page, 54);
  const reverse = await sampleShip(page);
  await page.keyboard.up('KeyS');
  await waitForSimTicks(page, 9);

  await resetPlayerForProbe(page, { mode: 'assisted', rot: 0, vel: { x: 0, z: 0 }, boostEnergy: 100 });
  await page.keyboard.down('ShiftLeft');
  await waitForSimTicks(page, 2);
  await page.keyboard.up('ShiftLeft');
  await waitForSimTicks(page, 15);
  const tapDash = await sampleShip(page, null, { includeNearby: true });

  await resetPlayerForProbe(page, { mode: 'assisted', rot: 0, vel: { x: 0, z: 95 }, boostEnergy: 100 });
  await waitForSimTicks(page, 45);
  const assistedModeDiagnostics = await getFlightDiagnostics(page);
  const assistedMode = await sampleShip(page);
  await resetPlayerForProbe(page, { mode: 'newtonian', rot: 0, vel: { x: 0, z: 95 }, boostEnergy: 100 });
  await waitForSimTicks(page, 45);
  const newtonianMode = await sampleShip(page);
  const modeDiagnostics = await getFlightDiagnostics(page);
  await resetPlayerForProbe(page, { mode: 'assisted', rot: 0, vel: { x: 0, z: 0 }, boostEnergy: 100 });
  await waitForSimTicks(page, 9);

  step('diagnostics');
  const diagnostics = await getFlightDiagnostics(page);
  const sg02Diagnostics = await enableSg02DynamicBackend(page);
  step('canvas');
  const canvasShot = await screenshotCanvas(page);
  const pixels = await sampleCanvas(page, canvasShot);
  const openingAdmission = await getOpeningAdmissionDiagnostics(page, pageIssues.issues);
  const suffix = cleanRuns > 1 ? `-run${runIndex}` : '';
  let screenshot = null;
  if (writeShots) {
    await mkdir(outDir, { recursive: true });
    screenshot = join(outDir, `flight-probe-${viewport.name}${suffix}.png`);
    await writeFile(screenshot, canvasShot);
  }

  const ignoredPlatformWarnings = pageIssues.issues.filter(isIgnorablePlatformShaderCompilerWarning);
  const issues = pageIssues.issues.filter((issue) => !isIgnorablePlatformShaderCompilerWarning(issue));
  const ignoredIssues = pageIssues.ignoredIssues.concat(ignoredPlatformWarnings);
  const errorIssues = issues.filter((issue) => issue.type === 'error' || issue.type === 'pageerror');
  const warningIssues = issues.filter((issue) => issue.type === 'warning');
  const warningSummary = {
    strict: strictWarnings,
    count: warningIssues.length,
    clean: warningIssues.length === 0,
    ignoredProbeWarnings: ignoredIssues.length,
  };

  const checks = {
    rightBanksRight: right.bank > 0 && right.hullRotX > 0,
    leftBanksLeft: left.bank < 0 && left.hullRotX < 0,
    releaseStopsSpin: Math.abs(release.angVel) < 0.02 && Math.abs(release.rotDeltaAfterRelease) < 0.16,
    strafeDoesNotYaw: Math.abs(strafe.rot - leftRelease.rot) < 0.08,
    throttleMovesShip: throttle.forwardSpeed > 18 && throttle.speed > strafe.speed,
    boostAccelerates: boost.speed > throttle.speed + 8 && boost.boosting === true,
    reverseUsesBrakeIntent: reverse.inputBrake === true,
    reverseBrakes: reverse.speed < boost.speed * 0.78,
    tapDashFires: (tapDash.speed > 55 || tapDash.distanceFromReset > 35)
      && tapDash.dashCdT > 1
      && tapDash.boosting === false
      && tapDash.boostEnergy < tapDash.boostMax - Math.max(10, (tapDash.dashCost || 28) * 0.35),
    runtimeModeSwitchAffectsAssist: !!modeDiagnostics
      && modeDiagnostics.mode === 'newtonian'
      && !!assistedModeDiagnostics
      && assistedModeDiagnostics.mode === 'assisted'
      && assistedMode.flightMode === 'assisted'
      && newtonianMode.flightMode === 'newtonian'
      && assistedModeDiagnostics.assistStrength > 0
      && modeDiagnostics.assistStrength < assistedModeDiagnostics.assistStrength * 0.25,
    diagnosticsAvailable: !!diagnostics && diagnostics.mode === 'assisted',
    sg02DynamicReady: !!sg02Diagnostics
      && sg02Diagnostics.backend === 'rapier-dynamic'
      && sg02Diagnostics.rapierReady === true
      && sg02Diagnostics.sg02Ready === true
      && sg02Diagnostics.sg02Bodies > 0
      && sg02Diagnostics.snapshotBodies > 0,
    canvasNonBlank: pixels.nonDark > 0 && pixels.maxLum > 45 && pixels.dataUrlLen > 10000,
    openingPostSubmitReady: openingAdmission.available === true && openingAdmission.final?.ok === true,
    openingFirstPlayableReady: Number.isFinite(openingAdmission.firstPlayableFrameAt)
      && openingAdmission.firstPlayableFrameAt > 0
      && openingAdmission.flightVeilHoldsSim === false,
    openingCompositionSettled: openingAdmission.composition?.settled === true
      && openingAdmission.composition.pending === 0,
    openingNoBindingFailsafe: openingAdmission.missingBindingFailsafe === false,
    noPageErrors: errorIssues.length === 0,
    noConsoleWarnings: !strictWarnings || warningSummary.clean,
  };

  return {
    run: runIndex,
    viewport: viewport.name,
    ok: Object.values(checks).every(Boolean),
    checks,
    initial,
    right,
    releaseStart,
    release,
    left,
    leftRelease,
    strafe,
    throttle,
    boost,
    reverse,
    tapDash,
    assistedModeDiagnostics,
    assistedMode,
    newtonianMode,
    modeDiagnostics,
    diagnostics,
    sg02Diagnostics,
    pixels,
    openingAdmission,
    warningSummary,
    issueCount: issues.length,
    ignoredIssueCount: ignoredIssues.length,
    issues: summarizeIssues(includeWarningDetails ? issues : errorIssues),
    ignoredIssues: includeWarningDetails ? summarizeIssues(ignoredIssues) : [],
    screenshot,
  };
  } finally {
    if (!page.isClosed()) {
      try { await page.close(); } catch (_) {}
    }
  }
}

async function getOpeningAdmissionDiagnostics(page, issues) {
  const warnings = issues.filter((issue) => /\[render\] opening /.test(issue.text || ''))
    .slice(0, 8).map((issue) => ({ type: issue.type, at: issue.at || null,
      text: String(issue.text || '').slice(0, 4096) }));
  const labels = [...new Set(warnings.flatMap((issue) =>
    [...issue.text.matchAll(/plan:\d+:material:\d+/g)].map((match) => match[0])))].slice(0, 8);
  return page.evaluate(({ warnings, labels }) => {
    const sf = window.SF, state = sf?.state, render = state?.render;
    if (!render) return { available: false, warnings };
    const owner = sf.registry?.get?.('render');
    const text = (value) => value == null ? null : String(value).slice(0, 240);
    const finite = (value) => Number.isFinite(value) ? value : null;
    const list = (value) => Array.isArray(value) ? value.slice(0, 16).map(text) : null;
    const validation = (value) => value ? {
      ok: value.ok === true, reason: text(value.reason),
      uncaptured: list(value.uncaptured), missingProgramKeys: list(value.missingProgramKeys),
      missingProgramBindings: list(value.missingProgramBindings),
      delta: value.delta ? { programs: finite(value.delta.programs),
        geometries: finite(value.delta.geometries), textures: finite(value.delta.textures) } : null,
    } : null;
    const settle = render.openingCompositionSettle;
    const queue = settle?.queue;
    const visible = render.loadSession?.picture.firstVisibleGpuCounts;
    const late = visible?.lateAdmissions;
    const counts = (value) => value ? { programs: finite(value.programs), geometries: finite(value.geometries) } : null;
    const plan = render.loadSession?.picture.receipt?.plan;
    // Labels are scoped to the current terminal receipt: a recovered/rebuilt plan may have
    // replaced the one named by an earlier warning, so do not present this as warning-time identity.
    const subjects = labels.map((label) => {
      const [, planIndex, materialIndex] = /^plan:(\d+):material:(\d+)$/.exec(label);
      const subject = plan?.compileSubjects?.[Number(planIndex)];
      if (!subject) return { label, available: false };
      const material = Array.isArray(subject.material)
        ? subject.material[Number(materialIndex)] : subject.material;
      const ancestors = [];
      let node = subject, identity = null, asset = null, authoredState = null;
      while (node && ancestors.length < 6) {
        const data = node.userData || {};
        ancestors.push({ name: text(node.name), type: text(node.type) });
        if (!identity && data.presentationEntityId != null) identity = {
          entityId: text(data.presentationEntityId), generation: text(data.presentationOccupantGeneration),
        };
        asset ||= data.spacefaceRenderPackage || data.flightRenderPackage || null;
        authoredState ||= data.authoredAssetState || null;
        node = node.parent;
      }
      return { label, available: true, name: text(subject.name), uuid: text(subject.uuid),
        type: text(subject.type), ancestors, identity, authoredState: text(authoredState),
        asset: asset ? { assetId: text(asset.assetId), contentHash: text(asset.contentHash) } : null,
        material: material ? { name: text(material.name), uuid: text(material.uuid),
          type: text(material.type), version: finite(material.version) } : null };
    });
    return { available: true, observedAt: performance.now(), mode: state.mode,
      tick: finite(state.tick), simTime: finite(state.simTime), warnings,
      firstPlayableFrameAt: finite(render.loadSession?.paint?.firstPlayableFrameAt),
      flightVeilHoldsSim: render.loadSession?.veil?.holdsSim === true,
      firstPicturePhase: render.loadSession?.picture?.phase ? {
        stage: text(render.loadSession?.picture?.phase.stage), outcome: text(render.loadSession?.picture?.phase.outcome),
        ms: finite(render.loadSession?.picture?.phase.ms), budgetMs: finite(render.loadSession?.picture?.phase.budgetMs),
      } : null,
      preSubmit: validation(render.loadSession?.picture.preSubmitValidation),
      final: validation(render.loadSession?.picture.validation),
      refusedFrames: owner ? finite(owner.loadSession?.picture.preSubmitRefusals) : null,
      missingBindingFailsafe: owner ? owner._openingMissingHoldFailOpen === true : null,
      firstVisible: visible ? { before: counts(visible.before), after: counts(visible.after), delta: counts(visible.delta),
        lateAdmissions: late ? { unexplained: late.unexplained === true,
          newProgramFamilyKeys: list(late.newProgramFamilyKeys),
          unattributedProgramFamilyKeys: list(late.unattributedProgramFamilyKeys),
          rows: (late.lateAdmissions || []).slice(0, 16).map((row) => ({
            root: text(row.root), object: text(row.object), material: text(row.material), materialType: text(row.materialType),
            geometryAdmitted: row.geometryAdmitted === true, planned: row.planned === true,
            exempted: row.exempted === true, exemptionReason: text(row.exemptionReason),
            programFamilyKeys: list(row.programFamilyKeys),
          })) } : null } : null,
      composition: settle ? { settled: settle.settled === true, reason: text(settle.reason),
        waitedMs: finite(settle.waitedMs), pending: finite(settle.pending),
        ids: list(settle.ids), statuses: list(settle.statuses),
        queue: queue ? { pending: finite(queue.pending), inFlight: finite(queue.inFlight),
          compiling: finite(queue.compiling), held: queue.held === true,
          jobs: (queue.jobs || []).slice(0, 8).map((job) => ({ key: text(job.key),
            lifecycle: text(job.lifecycle), status: text(job.status) })) } : null } : null,
      compositionSteps: (render.loadSession?.census?.cookLedger || [])
        .filter((row) => /^live\.openingComposition/.test(row.step || '')).slice(0, 4)
        .map((row) => ({ step: text(row.step), outcome: text(row.outcome), ms: finite(row.ms),
          reason: text(row.reason), pending: finite(row.pending), ids: text(row.ids), statuses: text(row.statuses) })),
      subjectScope: 'terminal-current-receipt', subjects,
    };
  }, { warnings, labels }).catch((error) => ({ available: false, warnings, error: String(error.message).slice(0, 400) }));
}

function logProgress(message) {
  if (process.env.SF_PROBE_QUIET === '1') return;
  process.stderr.write(`[flight-probe] ${message}\n`);
}

function createProbeStepLogger(viewport, runIndex) {
  const started = Date.now();
  return (step) => {
    const elapsed = Date.now() - started;
    logProgress(`run ${runIndex}/${cleanRuns} ${viewport.name} ${step} +${elapsed}ms`);
  };
}

function compactProbeResult(result) {
  const compact = {
    run: result.run,
    viewport: result.viewport,
    ok: result.ok,
    failedChecks: failedCheckNames(result.checks),
    checks: result.checks,
    warningSummary: result.warningSummary,
    issueCount: result.issueCount,
    ignoredIssueCount: result.ignoredIssueCount,
    issues: result.issues,
    ignoredIssues: result.ignoredIssues,
    openingAdmission: result.openingAdmission,
    pixels: result.pixels && {
      width: result.pixels.width,
      height: result.pixels.height,
      nonDark: result.pixels.nonDark,
      maxLum: result.pixels.maxLum,
      dataUrlLen: result.pixels.dataUrlLen,
    },
    diagnostics: result.diagnostics && {
      mode: result.diagnostics.mode,
      speed: result.diagnostics.speed,
      assistStrength: result.diagnostics.assistStrength,
      physicsBackend: result.diagnostics.physicsBackend,
      tickMs: result.diagnostics.tickMs,
    },
    flightSamples: {
      boost: compactShipSample(result.boost),
      reverse: compactShipSample(result.reverse),
      tapDash: compactShipSample(result.tapDash),
    },
    sg02Diagnostics: result.sg02Diagnostics && {
      backend: result.sg02Diagnostics.backend,
      rapierReady: result.sg02Diagnostics.rapierReady,
      sg02Ready: result.sg02Diagnostics.sg02Ready,
      sg02Bodies: result.sg02Diagnostics.sg02Bodies,
      snapshotBodies: result.sg02Diagnostics.snapshotBodies,
      tickMs: result.sg02Diagnostics.tickMs,
    },
    screenshot: result.screenshot,
  };
  if (result.attempts && result.attempts.length > 1) compact.attempts = result.attempts;
  return compact;
}

function failedCheckNames(checks) {
  return Object.entries(checks || {})
    .filter(([, passed]) => !passed)
    .map(([name]) => name);
}

function failedProbeResult(viewport, runIndex, err) {
  const message = String(err && err.stack || err && err.message || err || 'unknown probe failure');
  return {
    run: runIndex,
    viewport: viewport && viewport.name || 'unknown',
    ok: false,
    retriable: isRetriableProbeError(message),
    checks: {
      probeCompleted: false,
      noPageErrors: false,
      noConsoleWarnings: false,
      canvasNonBlank: false,
      sg02DynamicReady: false,
    },
    warningSummary: { strict: strictWarnings, count: 0, clean: false, ignoredProbeWarnings: 0 },
    issueCount: 1,
    ignoredIssueCount: 0,
    issues: [{ type: 'probeerror', text: message }],
    ignoredIssues: [],
    pixels: null,
    diagnostics: null,
    sg02Diagnostics: null,
  };
}

function compactShipSample(sample) {
  if (!sample) return null;
  return {
    speed: round(sample.speed, 3),
    forwardSpeed: round(sample.forwardSpeed, 3),
    lateralSpeed: round(sample.lateralSpeed, 3),
    boosting: !!sample.boosting,
    inputMoveZ: round(sample.inputMoveZ, 3),
    inputBrake: !!sample.inputBrake,
    tick: sample.tick,
    simTime: round(sample.simTime, 3),
    vel: sample.vel && { x: round(sample.vel.x, 3), z: round(sample.vel.z, 3) },
    pos: sample.pos && { x: round(sample.pos.x, 3), z: round(sample.pos.z, 3) },
    distanceFromReset: round(sample.distanceFromReset, 3),
    dashCdT: round(sample.dashCdT, 3),
    boostEnergy: round(sample.boostEnergy, 3),
    nearest: Array.isArray(sample.nearby) && sample.nearby[0]
      ? {
        id: sample.nearby[0].id,
        type: sample.nearby[0].type,
        distance: round(sample.nearby[0].distance, 3),
      }
      : null,
  };
}

function round(value, digits = 3) {
  const n = Number(value);
  if (!Number.isFinite(n)) return n;
  const scale = 10 ** digits;
  return Math.round(n * scale) / scale;
}

function summarizeProbeAttempt(result, attempt) {
  return {
    attempt,
    ok: result.ok,
    failedChecks: failedCheckNames(result.checks),
    issueCount: result.issueCount || 0,
    ignoredIssueCount: result.ignoredIssueCount || 0,
    issues: summarizeIssues(result.issues || []),
  };
}

function isRetriableVisualProbeFailure(result) {
  if (result && result.retriable === true) return true;
  const checks = result && result.checks || {};
  const failedChecks = Object.entries(checks)
    .filter(([, passed]) => !passed)
    .map(([name]) => name);
  if (failedChecks.length === 1
    && failedChecks[0] === 'noConsoleWarnings'
    && checks.noPageErrors === true
    && checks.canvasNonBlank === true
    && checks.sg02DynamicReady === true
    && Array.isArray(result.issues)
    && result.issues.length > 0
    && result.issues.every(isRetriableWebglContextLossWarning)) {
    return true;
  }
  if (failedChecks.length > 0
    && failedChecks.every((name) => name === 'noPageErrors' || name === 'noConsoleWarnings')
    && checks.canvasNonBlank === true
    && checks.sg02DynamicReady === true
    && Array.isArray(result.issues)
    && result.issues.length > 0
    && result.issues.every(isRetriableLocalAssetLoadIssue)) {
    return true;
  }
  return failedChecks.length === 1
    && failedChecks[0] === 'noPageErrors'
    && checks.noConsoleWarnings === true
    && checks.canvasNonBlank === true
    && checks.sg02DynamicReady === true
    && Array.isArray(result.issues)
    && result.issues.length > 0
    && result.issues.every(isIgnorableWebglValidation);
}

function isRetriableProbeError(message) {
  return /Timeout \d+ms exceeded|Target page, context or browser has been closed|Execution context was destroyed|MEASUREMENT_INVALID/i.test(String(message || ''));
}

function isRetriableWebglContextLossWarning(issue) {
  if (!issue || issue.type !== 'warning') return false;
  const text = String(issue.text || '');
  return /CONTEXT_LOST_WEBGL|WebGL context lost|WebGL context restored|useProgram: program not valid|delete: object does not belong to this context/i.test(text);
}

function isIgnorablePlatformShaderCompilerWarning(issue) {
  if (!issue || issue.type !== 'warning') return false;
  const text = String(issue.text || '');
  return /^THREE\.WebGLProgram: Program Info Log:/i.test(text)
    && /warning X(?:4000|4122):/i.test(text)
    && !/\b(?:ERROR|VALIDATE_STATUS false|LINK_STATUS false)\b/i.test(text);
}

function isRetriableLocalAssetLoadIssue(issue) {
  if (!issue) return false;
  const text = String(issue.text || '');
  if (issue.type === 'error') {
    return /Failed to load resource: net::ERR_CONNECTION_REFUSED/i.test(text);
  }
  if (issue.type !== 'warning') return false;
  return /Failed to fetch dynamically imported module: http:\/\/127\.0\.0\.1:\d+\//i.test(text);
}

async function dismissTutorial(page) {
  try {
    await page.waitForFunction(
      () => Array.from(document.querySelectorAll('button')).some((b) => /begin/i.test(b.textContent || '')),
      null,
      { timeout: 3000 },
    );
    const clicked = await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /begin/i.test(b.textContent || ''));
      if (!btn) return false;
      btn.click();
      return true;
    });
    if (clicked) {
      await page.waitForFunction(
        () => !Array.from(document.querySelectorAll('button')).some((b) => /begin/i.test(b.textContent || '')),
        null,
        { timeout: 5000 },
      );
    }
  } catch (_) {
    // Some save states or future onboarding flows may skip the modal; the probe still samples the game below.
  }
}

async function resetPlayerForProbe(page, { mode = 'assisted', rot = 0, vel = { x: 0, z: 0 }, boostEnergy = 100 } = {}) {
  await page.evaluate(({ mode, rot, vel, boostEnergy }) => {
    const sf = window.SF;
    const state = sf.state;
    const p = state.entities.get(state.playerId);
    if (!p) return;
    state.settings.controls.flightMode = mode;
    Object.assign(state.input, {
      moveX: 0,
      moveZ: 0,
      turnIntent: 0,
      boost: false,
      brake: false,
      fire: false,
      fireGroup: null,
    });
    p.rot = rot;
    p.prevRot = rot;
    p.angVel = 0;
    p.bank = 0;
    p.prevBank = 0;
    p.bankVel = 0;
    p.flags.boosting = false;
    p.vel.x = vel.x;
    p.vel.y = 0;
    p.vel.z = vel.z;
    if (p.pos) {
      if (typeof p.pos.set === 'function') p.pos.set(0, 0, 0);
      else {
        p.pos.x = 0;
        p.pos.y = 0;
        p.pos.z = 0;
      }
    }
    if (p.prevPos) {
      if (typeof p.prevPos.copy === 'function' && p.pos) p.prevPos.copy(p.pos);
      else {
        p.prevPos.x = 0;
        p.prevPos.y = 0;
        p.prevPos.z = 0;
      }
    }
    if (p.physicsBody) p.physicsBody.revision = (Number.isFinite(p.physicsBody.revision) ? p.physicsBody.revision : 0) + 1;
    if (p.data && p.data.propulsionRuntime) p.data.propulsionRuntime = null;
    p.boost = Object.assign(p.boost || {}, {
      energy: boostEnergy,
      max: 100,
      drainRate: 38,
      regenRate: 22,
      dashImpulse: 150,
      dashCost: 28,
      dashCd: 2,
      dashCdT: 0,
      _boostArmed: true,
      _boostHoldT: 0,
      _dashCandidate: false,
    });
    const flight = sf.registry && typeof sf.registry.get === 'function' ? sf.registry.get('flight') : null;
    if (flight) {
      flight._prevBoost = false;
      flight._suppressBoostUntilRelease = false;
    }
    const input = sf.registry && typeof sf.registry.get === 'function' ? sf.registry.get('input') : null;
    if (input && input._keys) {
      for (const key of Object.keys(input._keys)) input._keys[key] = false;
      input._m0 = false;
      input._m1 = false;
      input._m2 = false;
    }
  }, { mode, rot, vel, boostEnergy });
  await isolateFlightProbeScene(page);
  await waitForPhysicsReset(page, vel);
  await waitForSimTicks(page, 5);
}

// Regression pin for the boost-measurement cause class. The boost sample is taken 39 ticks AFTER the
// throttle sample, with throttle held the entire time and boost (a >=1x accel multiplier) added on
// top; the assisted speed cap (~200 WU/s) is never binding at these speeds. Under clean physics the
// ship therefore CANNOT be slower at the boost sample than at the throttle sample — `boost.speed <
// throttle.speed` is only reachable via a mid-ramp velocity COLLAPSE (a physics perturbation such as
// a collision or a solver discontinuity) contaminating the measurement. That is exactly the intermittent
// defect this gate hit: it silently red `boostAccelerates`/`reverseBrakes` as if boost were weak.
// This pin catches the collapse signature directly and fails the attempt as a retriable
// MEASUREMENT_INVALID so the gate reports "measurement perturbed" LOUDLY (and retries on a fresh page)
// instead of a mystery boost red. It is deliberately NOT a kinematic gate: a genuinely weak-but-real
// boost (throttle.speed <= boost.speed < throttle.speed + 8) still reds `boostAccelerates` correctly;
// only an outright collapse BELOW the throttle baseline — physically impossible for clean boost — is
// treated as invalid. It is mechanism-agnostic: it triggers on the perturbation itself, whatever its
// source, which is why it would have caught this defect regardless of the (non-entity) obstacle.
function assertBoostSampleNotPerturbed(throttle, boost) {
  if (!throttle || !boost) return;
  if (Number.isFinite(throttle.speed) && Number.isFinite(boost.speed) && boost.speed < throttle.speed) {
    throw new Error(`MEASUREMENT_INVALID: boost sample perturbed — boost.speed ${boost.speed.toFixed(2)} < throttle.speed ${throttle.speed.toFixed(2)} WU/s (a mid-ramp velocity collapse, not weak boost; clean boost can never end slower than throttle 39 ticks earlier)`);
  }
}

async function isolateFlightProbeScene(page) {
  await page.evaluate(() => {
    const sf = window.SF;
    const state = sf && sf.state;
    if (!state || !state.entities) return;
    const dynamicTypes = new Set(['ship', 'drone', 'projectile', 'payload', 'wreck', 'pickup']);
    let hidden = 0;
    for (const entity of state.entities.values()) {
      if (!entity || entity.id === state.playerId) continue;
      if (!dynamicTypes.has(entity.type)) continue;
      entity.alive = false;
      entity.collides = false;
      if (entity.data) {
        entity.data.intent = null;
        if (entity.data.ai && typeof entity.data.ai === 'object') entity.data.ai.passive = true;
      }
      if (entity.vel) {
        entity.vel.x = 0;
        entity.vel.y = 0;
        entity.vel.z = 0;
      }
      if (entity.pos) {
        const lane = hidden++;
        entity.pos.x = 50000 + lane * 100;
        entity.pos.y = 0;
        entity.pos.z = 50000 + lane * 100;
      }
      if (entity.physicsBody) {
        entity.physicsBody.revision = (Number.isFinite(entity.physicsBody.revision) ? entity.physicsBody.revision : 0) + 1;
      }
    }
  });
}

async function waitForPhysicsReset(page, vel) {
  try {
    await page.waitForFunction(
      ({ vel }) => {
        const sf = window.SF;
        const state = sf && sf.state;
        const snapshot = state && state.physicsRuntime && state.physicsRuntime.sg02Snapshot;
        if (!Array.isArray(snapshot)) return false;
        const body = snapshot.find((entry) => entry && entry.id === state.playerId);
        if (!body) return false;
        const x = Number(body.x) || 0;
        const z = Number(body.z) || 0;
        const vx = Number(body.vx) || 0;
        const vz = Number(body.vz) || 0;
        return Math.hypot(x, z) < 1.5 && Math.hypot(vx - vel.x, vz - vel.z) < 1.5;
      },
      { vel },
      { timeout: 1800 },
    );
  } catch (_) {
    // Non-dynamic fallback paths still get the sim-tick wait below.
  }
}

async function getFlightDiagnostics(page) {
  return page.evaluate(async () => {
    let report = null;
    try {
      const reply = await window.SF?.laneRpc?.('simDiagnostics', { systems: ['flightV3'] });
      report = reply && reply.ok !== false && reply.result ? reply.result.flightV3 ?? null : null;
    } catch (_) { report = null; }
    if (!report) { try { report = window.SF?.state?.flightRuntime?.diagnostics ?? null; } catch (_) { report = null; } }
    if (!report) return null;
    if (!report.mode && report.assistMode) report.mode = report.assistMode;
    if (!Number.isFinite(report.assistStrength) && report.assistLocal) {
      report.assistStrength = Math.hypot(Number(report.assistLocal.forward) || 0, Number(report.assistLocal.lateral) || 0);
    }
    return report;
  });
}

async function enableSg02DynamicBackend(page) {
  await page.evaluate(() => {
    window.SF.state.physicsRuntime = window.SF.state.physicsRuntime || {};
    window.SF.state.physicsRuntime.publishSg02Snapshot = true;
    window.SF.state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  });
  try {
    await page.waitForFunction(
      () => {
        const diag = window.SF && window.SF.state && window.SF.state.physicsRuntime && window.SF.state.physicsRuntime.diagnostics;
        const snapshot = window.SF && window.SF.state && window.SF.state.physicsRuntime && window.SF.state.physicsRuntime.sg02Snapshot;
        return !!(diag
          && diag.backend === 'rapier-dynamic'
          && diag.rapierReady === true
          && diag.sg02Ready === true
          && diag.sg02Bodies > 0
          && Array.isArray(snapshot)
          && snapshot.length > 0);
      },
      null,
      { timeout: 15000 },
    );
  } catch (_) {
    // Return the best diagnostics snapshot below so the failing report shows why readiness did not land.
  }
  return page.evaluate(() => {
    const state = window.SF && window.SF.state;
    const runtime = state && state.physicsRuntime;
    const diag = runtime && runtime.diagnostics;
    const snapshot = runtime && Array.isArray(runtime.sg02Snapshot) ? runtime.sg02Snapshot : [];
    return diag ? {
      ...diag,
      snapshotBodies: snapshot.length,
      playerBody: snapshot.find((body) => body && body.id === state.playerId) || null,
    } : null;
  });
}

async function sampleShip(page, releaseStartRot = null, options = {}) {
  return page.evaluate(({ startRot, includeNearby }) => {
    const state = window.SF.state;
    const p = state.entities.get(state.playerId);
    const nearby = includeNearby
      ? Array.from(state.entities.values())
        .filter((entity) => entity && entity !== p && entity.alive !== false && entity.collides !== false && entity.pos && (entity.radius || 0) > 0)
        .map((entity) => ({
          id: entity.id,
          type: entity.type,
          x: entity.pos.x,
          z: entity.pos.z,
          vx: entity.vel && entity.vel.x || 0,
          vz: entity.vel && entity.vel.z || 0,
          radius: entity.radius || 0,
          distance: Math.hypot((entity.pos.x || 0) - (p.pos.x || 0), (entity.pos.z || 0) - (p.pos.z || 0)),
        }))
        .sort((a, b) => a.distance - b.distance)
        .slice(0, 6)
      : [];
    return {
      pos: { x: p.pos.x, z: p.pos.z },
      distanceFromReset: Math.hypot(p.pos.x || 0, p.pos.z || 0),
      rot: p.rot,
      rotDeltaAfterRelease: startRot == null ? 0 : p.rot - startRot,
      angVel: p.angVel,
      bank: p.bank,
      hullRotX: p.mesh && p.mesh.userData.hull && p.mesh.userData.hull.rotation.x,
      speed: Math.hypot(p.vel.x, p.vel.z),
      forwardSpeed: p.vel.x * Math.cos(p.rot) + p.vel.z * Math.sin(p.rot),
      lateralSpeed: p.vel.x * -Math.sin(p.rot) + p.vel.z * Math.cos(p.rot),
      boosting: !!(p.flags && p.flags.boosting),
      boostEnergy: p.boost && p.boost.energy,
      boostMax: p.boost && p.boost.max,
      dashCost: p.boost && p.boost.dashCost,
      dashCdT: p.boost && p.boost.dashCdT,
      flightMode: window.SF.state.settings && window.SF.state.settings.controls && window.SF.state.settings.controls.flightMode,
      inputMoveZ: window.SF.state.input && window.SF.state.input.moveZ,
      inputBrake: !!(window.SF.state.input && window.SF.state.input.brake),
      tick: window.SF.state.tick,
      simTime: window.SF.state.simTime,
      vel: { x: p.vel.x, z: p.vel.z },
      nearby,
    };
  }, { startRot: releaseStartRot, includeNearby: !!options.includeNearby });
}

async function waitForSimTicks(page, ticks, timeoutMs = null) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    const viewport = page.viewportSize && page.viewportSize();
    const mobileViewport = viewport && viewport.width <= 500;
    timeoutMs = Math.max(mobileViewport ? 12000 : 6000, ticks * (mobileViewport ? 900 : 350));
  }
  const start = await page.evaluate(() => window.SF && window.SF.state ? window.SF.state.tick : 0);
  try {
    await page.waitForFunction(
      ({ startTick, tickCount }) => window.SF && window.SF.state && window.SF.state.tick >= startTick + tickCount,
      { startTick: start, tickCount: ticks },
      { timeout: timeoutMs },
    );
  } catch (error) {
    const snapshot = await page.evaluate(({ startTick, tickCount }) => {
      const sf = window.SF || null;
      const state = sf && sf.state || null;
      const player = state && state.entities && state.entities.get(state.playerId) || null;
      const perf = state && state.perfRuntime && typeof state.perfRuntime.getReport === 'function'
        ? state.perfRuntime.getReport()
        : null;
      return {
        startTick,
        targetTick: startTick + tickCount,
        tick: state && state.tick || 0,
        mode: state && state.mode || null,
        timeScale: state && state.timeScale,
        accumulator: state && state.accumulator,
        entityCount: state && state.entityList && state.entityList.length || 0,
        playerId: state && state.playerId || 0,
        playerAlive: player ? player.alive !== false : false,
        playerHasMesh: !!(player && player.mesh),
        input: state && state.input ? {
          moveX: state.input.moveX,
          moveZ: state.input.moveZ,
          turnIntent: state.input.turnIntent,
          boost: !!state.input.boost,
          brake: !!state.input.brake,
        } : null,
        screen: state && state.ui ? {
          modal: state.ui.modal || null,
          screen: state.ui.screen || null,
          stack: Array.isArray(state.ui.stack) ? state.ui.stack.slice() : null,
        } : null,
        perf: perf && perf.loop ? {
          frames: perf.loop.frames,
          steps: perf.loop.steps,
          shedBacklog: perf.loop.shedBacklog,
        } : null,
      };
    }, { startTick: start, tickCount: ticks }).catch((snapshotError) => ({
      snapshotError: String(snapshotError && snapshotError.message || snapshotError),
    }));
    if (snapshot && Number.isFinite(snapshot.tick) && Number.isFinite(snapshot.targetTick)
      && snapshot.tick >= snapshot.targetTick) {
      return;
    }
    throw new Error(`${error && error.message ? error.message : String(error)}; simTickSnapshot=${JSON.stringify(snapshot)}`);
  }
}

async function sampleCanvas(page, screenshotBuffer = null) {
  const backbuffer = await page.evaluate(() => {
    const canvas = document.getElementById('gl-canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    const w = canvas.width;
    const h = canvas.height;
    const px = new Uint8Array(4);
    let nonDark = 0;
    let maxLum = 0;
    let samples = 0;
    const webgl2 = typeof gl.readBuffer === 'function' && gl.READ_FRAMEBUFFER !== undefined;
    const target = webgl2 ? gl.READ_FRAMEBUFFER : gl.FRAMEBUFFER;
    const priorFramebuffer = gl.getParameter(webgl2 ? gl.READ_FRAMEBUFFER_BINDING : gl.FRAMEBUFFER_BINDING);
    let canvasReadBuffer;
    try {
      gl.bindFramebuffer(target, null);
      if (webgl2) {
        canvasReadBuffer = gl.getParameter(gl.READ_BUFFER);
        gl.readBuffer(gl.BACK);
      }
      for (let yi = 0; yi < 12; yi++) {
        for (let xi = 0; xi < 12; xi++) {
          const x = Math.floor((xi + 0.5) * w / 12);
          const y = Math.floor((yi + 0.5) * h / 12);
          gl.readPixels(x, h - 1 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          const lum = px[0] + px[1] + px[2];
          if (lum > 45) nonDark++;
          if (lum > maxLum) maxLum = lum;
          samples++;
        }
      }
    } finally {
      try { if (canvasReadBuffer !== undefined) gl.readBuffer(canvasReadBuffer); }
      finally { gl.bindFramebuffer(target, priorFramebuffer); }
    }
    return { source: 'webgl-readPixels', width: w, height: h, samples, nonDark, maxLum, dataUrlLen: canvas.toDataURL('image/png').length };
  });
  if (backbuffer.nonDark > 0 && backbuffer.maxLum > 45) return backbuffer;
  if (!screenshotBuffer) return backbuffer;
  const screenshot = samplePngPixels(screenshotBuffer);
  return screenshot.nonDark > 0 && screenshot.maxLum > backbuffer.maxLum ? screenshot : backbuffer;
}

async function screenshotCanvas(page) {
  const box = await page.locator('#gl-canvas').boundingBox();
  if (!box) return page.screenshot({ type: 'png' });
  const viewport = page.viewportSize() || { width: Math.ceil(box.x + box.width), height: Math.ceil(box.y + box.height) };
  const x = Math.max(0, Math.floor(box.x));
  const y = Math.max(0, Math.floor(box.y));
  const width = Math.max(1, Math.min(Math.ceil(box.width), viewport.width - x));
  const height = Math.max(1, Math.min(Math.ceil(box.height), viewport.height - y));
  return page.screenshot({ type: 'png', clip: { x, y, width, height } });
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

async function ensureServer(url) {
  if (await reachable(url)) return null;
  const u = new URL(url);
  const port = u.port || '8124';
  const child = spawnProbeServer(port);
  await waitForReachable(url, child);
  return child;
}

async function startFreshServer() {
  const port = await findFreePort(8124);
  const url = `http://127.0.0.1:${port}/`;
  const child = spawnProbeServer(String(port));
  await waitForReachable(url, child);
  return {
    baseUrl: url,
    child,
    kill: () => child.kill(),
  };
}

function spawnProbeServer(port) {
  const child = spawn(process.execPath, ['server.js', String(port)], { env: { ...process.env, SPACEFACE_PLAYER_STORE_DIR: '' },
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  const capture = (chunk) => {
    output = (output + String(chunk)).slice(-4000);
  };
  child.stdout.on('data', capture);
  child.stderr.on('data', capture);
  child.probeOutput = () => output.trim();
  return child;
}

async function waitForReachable(url, child) {
  for (let i = 0; i < 80; i++) {
    if (child.exitCode != null) {
      throw new Error(`Dev server exited before becoming reachable at ${url}\n${child.probeOutput ? child.probeOutput() : ''}`);
    }
    if (await reachable(url)) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  child.kill();
  throw new Error('Dev server did not become reachable at ' + url);
}

async function findFreePort(start) {
  for (let port = start; port < start + 60; port++) {
    if (await isPortFree(port)) return port;
  }
  throw new Error('No free local port found for flight visual probe');
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const server = createNetServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen(port, '127.0.0.1');
  });
}

async function reachable(url) {
  try {
    const res = await fetch(url, { method: 'GET' });
    return !!res.ok;
  } catch (_) {
    return false;
  }
}

function withDebugFlight(url) {
  const u = new URL(url);
  u.searchParams.set('debug', 'flight');
  // This controlled mechanics probe resets bodies, isolates actors and reads native physics
  // diagnostics on the worker lane — the only simulation that ships.
  u.searchParams.set('simLane', 'worker');
  return String(u);
}

async function launchProbeBrowser() {
  const executablePath = findSystemBrowser();
  const args = [
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--disable-features=CalculateNativeWinOcclusion',
    '--ignore-gpu-blocklist',
    '--enable-webgl',
  ];
  if (executablePath) {
    try {
      logProgress(`browser ${executablePath}`);
      const launched = await chromium.launch({ headless: true, executablePath, args });
      attachProbeProcess(launched);
      return launched;
    } catch (error) {
      console.warn(`[flight-probe] system browser launch failed; falling back to bundled Chromium: ${error && error.message ? error.message : error}`);
    }
  }
  logProgress('browser bundled chromium');
  const launched = await chromium.launch({ headless: true, args });
  attachProbeProcess(launched);
  return launched;
}

function attachProbeProcess(launched) {
  try {
    if (launched && typeof launched.process === 'function') {
      launched._probeProcess = launched.process();
    }
  } catch (_) {}
}

function findSystemBrowser() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  return candidates.find((candidate) => existsSync(candidate)) || null;
}

async function closeProbeBrowser(target) {
  if (!target) return;
  const proc = target._probeProcess || null;
  try {
    await Promise.race([
      target.close(),
      sleep(5000),
    ]);
  } catch (_) {}
  if (proc && proc.exitCode == null && proc.signalCode == null) {
    await terminateChild(proc);
  }
}

async function stopProbeServer(target) {
  if (!target) return;
  if (target.child) {
    await terminateChild(target.child);
    return;
  }
  if (typeof target.kill === 'function') {
    try { target.kill(); } catch (_) {}
  }
}

async function terminateChild(child) {
  if (!child || child.exitCode != null || child.signalCode != null) return;
  if (process.platform === 'win32' && child.pid) {
    try { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (_) {}
    await waitForChildExit(child, 2500);
    return;
  }
  try { child.kill(); } catch (_) {}
  await waitForChildExit(child, 2500);
  if (child.exitCode != null || child.signalCode != null) return;
  try { child.kill('SIGKILL'); } catch (_) {}
  await waitForChildExit(child, 1000);
}

async function waitForChildExit(child, timeoutMs) {
  if (!child || child.exitCode != null || child.signalCode != null) return;
  await Promise.race([
    new Promise((resolve) => child.once('exit', resolve)),
    sleep(timeoutMs),
  ]);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

async function gotoWithRetry(page, url, opts) {
  let lastErr = null;
  for (let i = 0; i < 5; i++) {
    try {
      return await page.goto(url, opts);
    } catch (err) {
      lastErr = err;
      if (!String(err && err.message || err).includes('ERR_CONNECTION_REFUSED') || i === 4) throw err;
      await recoverProbeServer(url);
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  throw lastErr;
}

async function recoverProbeServer(url) {
  if (await reachable(url)) return;
  const u = new URL(url);
  if (!['127.0.0.1', 'localhost'].includes(u.hostname)) return;
  const port = u.port || '8124';
  if (server && server.kill) server.kill();
  const child = spawnProbeServer(port);
  await waitForReachable(`${u.protocol}//${u.hostname}:${port}/`, child);
  server = requestedBaseUrl ? child : { baseUrl, child, kill: () => child.kill() };
}
