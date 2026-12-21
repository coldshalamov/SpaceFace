// The short player journey that is the release gate's smoke.
//
// One definition of the row contract, the report judgment, the recovery
// observations and the release-decision evidence summary. scripts/probe-player-build.mjs
// runs the integrated session, scripts/fleet/gate.mjs judges its report, and
// test/player-journey.test.mjs covers this contract with local fixtures.
//
// Pure data and pure functions only: no browser, no filesystem reads, no game imports.
import { isAbsolute, resolve as resolvePath } from 'node:path';

export const PLAYER_JOURNEY_SCHEMA = 'spaceface.playerJourney.v1';
export const PLAYER_JOURNEY_DOORS = Object.freeze(['SWARM', 'SWARM_AGAIN', 'ADVENTURE']);
export const PLAYER_JOURNEY_CONTROL_KEYS = Object.freeze(['FLIGHT', 'THRUST', 'CONTROL']);

// Door rows stay last: the landing-gate fixture removes the last row to prove a
// missing check is refused, and ADVENTURE_CONTROL is the row it names.
export const PLAYER_JOURNEY_ROWS = Object.freeze([
  'CHROMIUM_HARDWARE',
  'TITLE',
  'NO_DEV_HOOKS',
  'TITLE_RETURN',
  'SWARM_RESUME',
  'SWARM_FOCUS',
  'SWARM_GRAPHICS_RECOVERY',
  'SWARM_AGAIN_FRESH',
  'SWARM_RUN_OVER',
  'NO_CONSOLE_ERRORS',
  'SWARM_STARTER_SELECTED',
  ...PLAYER_JOURNEY_DOORS.flatMap(door => PLAYER_JOURNEY_CONTROL_KEYS.map(key => `${door}_${key}`)),
]);

// Judge the player-bundle report exactly as the gate must: the run passed on the
// built root with the hardware path, and every required journey row appears once.
export function validatePlayerJourneyReport(report, { webRoot } = {}) {
  if (!report || typeof report !== 'object' || Array.isArray(report)
      || report.ok !== true || typeof report.webRoot !== 'string' || !report.webRoot || !isAbsolute(report.webRoot)
      || typeof webRoot !== 'string' || !webRoot || resolvePath(report.webRoot) !== resolvePath(webRoot)
      || report.sourceRoot !== false || report.chromiumHardware !== true || report.chromiumSoftware !== false
      || report.scope !== 'player-route' || !Array.isArray(report.results)
      || report.results.some(row => !row || row.pass !== true)) {
    throw new Error('Invalid player-bundle report or wrong retail root');
  }
  for (const name of PLAYER_JOURNEY_ROWS) {
    if (report.results.filter(row => row.name === name).length !== 1) {
      throw new Error(`Missing or duplicate player check ${name}`);
    }
  }
  return {
    schema: PLAYER_JOURNEY_SCHEMA,
    rows: report.results.map(row => row.name),
    releaseEvidence: summarizeReleaseEvidence(report),
  };
}

// A launch that lands on the game's startup-failure pane (a missing admission,
// a failed load stage) gets one public Retry before the run is refused.
export function planStartupRecovery({ failure, recoveryAttempted = false } = {}) {
  if (!failure) return { action: 'continue', reason: 'no startup failure' };
  const stage = String(failure.stage ?? 'startup');
  const code = String(failure.code ?? 'GAME_START_FAILED');
  if (recoveryAttempted) {
    return { action: 'fail', reason: `launch failed again after Retry at ${stage} (${code})` };
  }
  return { action: 'retry', reason: `launch failed at ${stage} (${code}); pressing Retry once` };
}

// One public Retry after a startup failure, judged on what the second launch
// actually did. The probe owns the page locators and the armory Launch; this
// helper owns the attempt count and the recovery row, so a second failure, a
// failed click and a rejected wait each keep their real cause.
export async function attemptStartupRecovery({
  observation,
  door = 'SWARM',
  verifyFlightAdapter = false,
  clickRetry,
  waitForLaunch,
  record = () => {},
  trace = () => {},
  now = () => globalThis.performance?.now?.() ?? Date.now(),
} = {}) {
  if (!observation?.startupFailure || !verifyFlightAdapter) return observation;
  const failure = observation.startupFailure;
  const stageCode = f => `${f?.stage || 'startup'}/${f?.code || 'GAME_START_FAILED'}`;
  const plan = planStartupRecovery({ failure });
  trace(`${door} startup failure (${plan.reason}): ${failure.message || 'no technical detail'}`);
  if (plan.action !== 'retry') {
    record('STARTUP_RECOVERY', false, plan.reason);
    return observation;
  }
  let clicked;
  try {
    clicked = await clickRetry();
  } catch (error) {
    const cause = String(error?.message || error);
    trace(`Retry click failed: ${cause.slice(0, 160)}`);
    record('STARTUP_RECOVERY', false,
      `startup failure without a usable Retry button: ${stageCode(failure)} (Retry click failed: ${cause})`);
    return observation;
  }
  if (!clicked) {
    record('STARTUP_RECOVERY', false,
      `startup failure without a usable Retry button: ${stageCode(failure)} (Retry button unavailable)`);
    return observation;
  }
  const retrySince = now();
  let recovered;
  try {
    recovered = await waitForLaunch(retrySince);
  } catch (error) {
    const cause = String(error?.message || error);
    trace(`Retry wait failed: ${cause.slice(0, 160)}`);
    record('STARTUP_RECOVERY', false,
      `Retry wait failed after ${door} startup failure ${stageCode(failure)}: ${cause}`);
    throw error;
  }
  if (recovered?.startupFailure) {
    const secondFailure = recovered.startupFailure;
    const again = planStartupRecovery({ failure: secondFailure, recoveryAttempted: true });
    const detail = `${again.reason} (first: ${stageCode(failure)}; second: ${stageCode(secondFailure)}): ${secondFailure.message || 'no technical detail'}`;
    record('STARTUP_RECOVERY', false, detail);
    throw new Error(`Loading interrupted after Retry: ${detail}`);
  }
  const retrySeconds = ((now() - retrySince) / 1000).toFixed(1);
  record('STARTUP_RECOVERY', true,
    `Retry recovered ${door} from ${stageCode(failure)} in ${retrySeconds} s`);
  return recovered;
}

function thrustDetail(speedBefore, speedAfter, thrustOnLine) {
  const passed = Number.isFinite(speedBefore) && Number.isFinite(speedAfter)
    && thrustOnLine === true && speedAfter >= 20 && speedAfter > speedBefore;
  return { passed, detail: `HUD speed ${speedBefore} → ${speedAfter}${thrustOnLine === true ? '' : ' (thrust missed its line)'}` };
}

export function evaluateFlightResume({
  pauseVisible, screensHidden, speedBefore, speedAfter, thrustOnLine,
} = {}) {
  const problems = [];
  if (pauseVisible !== false) problems.push('pause sheet stayed visible after resume');
  if (screensHidden !== true) problems.push('screens did not close after resume');
  const control = thrustDetail(speedBefore, speedAfter, thrustOnLine);
  if (!control.passed) problems.push(control.detail);
  return {
    pass: problems.length === 0,
    detail: problems.length ? problems.join('; ') : `pause closed; ${control.detail}`,
  };
}

export function evaluateFocusChange({
  plateVisibleOnLoss, plateText = '', heldSpeedSteady = null,
  plateVisibleAfterInput, screensHiddenAfterInput, speedBefore, speedAfter, thrustOnLine,
} = {}) {
  const problems = [];
  if (plateVisibleOnLoss !== true) problems.push('focus-loss plate did not appear');
  if (heldSpeedSteady !== true) problems.push('HUD speed did not hold steady while paused');
  if (plateVisibleAfterInput !== false) problems.push('focus-loss plate stayed visible after active input');
  if (screensHiddenAfterInput !== true) problems.push('flight did not return after focus loss');
  const control = thrustDetail(speedBefore, speedAfter, thrustOnLine);
  if (!control.passed) problems.push(control.detail);
  const plate = plateVisibleOnLoss === true
    ? `plate "${plateText || 'Paused'}" shown${heldSpeedSteady === true ? ', world speed held' : ''}` : 'no plate';
  return {
    pass: problems.length === 0,
    detail: problems.length ? problems.join('; ') : `${plate}; input cleared it; ${control.detail}`,
  };
}

// Serialized into the player page. Reads only DOM facts a player sees, so it works on
// the built bundle with no debug hook. The journey evaluators judge exactly these fields.
export function readPlayerJourneyUiState() {
  const visibleBox = (el) => {
    if (!el) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) < 0.05) return false;
    return Boolean(el.getClientRects?.().length);
  };
  const hud = document.getElementById('hud');
  const screens = document.getElementById('screens');
  const overlay = document.getElementById('boot-overlay');
  return {
    titleVisible: visibleBox(document.querySelector('[data-screen="mainMenu"]')),
    hudVisible: Boolean(hud) && hud.getAttribute('aria-hidden') !== 'true' && hud.inert !== true && visibleBox(hud),
    screensHidden: screens?.getAttribute('aria-hidden') === 'true',
    pauseVisible: visibleBox(document.querySelector('[data-screen="pause"]')),
    runOverVisible: visibleBox(document.querySelector('.sf-runover')),
    focusPlateVisible: Boolean(document.getElementById('sf-focus-pause')),
    worldHoldVisible: Boolean(document.getElementById('sf-world-hold') || document.getElementById('runtime-reconnecting')),
    bootOverlayVisible: Boolean(overlay) && !overlay.classList.contains('hidden') && getComputedStyle(overlay).display !== 'none',
  };
}

export function evaluateSecondEntryFreshness({
  titleVisible, hudVisible, screensHidden, pauseVisible, runOverVisible,
  focusPlateVisible, worldHoldVisible, bootOverlayVisible,
} = {}) {
  const problems = [];
  if (titleVisible === true) problems.push('title still visible');
  if (hudVisible !== true) problems.push('flight HUD not visible');
  if (screensHidden !== true) problems.push('screens not closed');
  if (pauseVisible === true) problems.push('pause sheet left open');
  if (runOverVisible === true) problems.push('previous Run over plate still visible');
  if (focusPlateVisible === true) problems.push('focus-loss plate left visible');
  if (worldHoldVisible === true) problems.push('world-hold plate left visible');
  if (bootOverlayVisible === true) problems.push('loading overlay left visible');
  return {
    pass: problems.length === 0,
    detail: problems.length ? problems.join('; ')
      : 'second entry started clean: HUD live, screens closed, no run-over, pause, focus or hold plate',
  };
}

export function evaluateContextRecovery({
  extensionAvailable, reason = '', lost, restored, contextLost,
  worldHoldVisible, screensHidden, speedBefore, speedAfter, thrustOnLine,
  frameNonblank, frameMoving, elapsedMs = null, pictureErrors = [],
} = {}) {
  if (extensionAvailable !== true) {
    return { pass: false, detail: `WEBGL_lose_context unavailable: ${reason || 'unknown'}` };
  }
  const problems = [];
  if (lost !== true) problems.push('context loss event not observed');
  if (restored !== true) problems.push('context restore event not observed');
  if (contextLost !== false) problems.push('WebGL context stayed lost');
  if (worldHoldVisible !== false) problems.push('world-hold plate stayed visible after restore');
  if (screensHidden !== true) problems.push('flight screens did not return after restore');
  const control = thrustDetail(speedBefore, speedAfter, thrustOnLine);
  if (!control.passed) problems.push(control.detail);
  if (frameNonblank !== true) problems.push('recovered picture was blank');
  if (frameMoving !== true) problems.push('recovered picture did not move under W');
  for (const error of Array.isArray(pictureErrors) ? pictureErrors : []) problems.push(`capture: ${error}`);
  return {
    pass: problems.length === 0,
    detail: problems.length ? problems.join('; ')
      : `context restored${Number.isFinite(elapsedMs) ? ` in ${elapsedMs} ms` : ''}; picture moved; ${control.detail}`,
  };
}

// Contradictory overlays a player can see at once (an open sheet under the
// focus-loss plate, title and flight HUD together, and so on).
export function findVisibleUiConflicts(state = {}) {
  const conflicts = [];
  const visible = key => state?.[key] === true;
  if (visible('titleVisible') && visible('hudVisible')) conflicts.push('title and flight HUD visible together');
  if (visible('pauseVisible') && visible('runOverVisible')) conflicts.push('pause sheet and Run over plate visible together');
  if (visible('focusPlateVisible') && (visible('pauseVisible') || visible('runOverVisible'))) {
    conflicts.push('focus-loss plate visible over another overlay');
  }
  if (visible('worldHoldVisible') && (visible('pauseVisible') || visible('runOverVisible'))) {
    conflicts.push('world-hold plate visible over another overlay');
  }
  return conflicts;
}

// The release decision's sidecar: what the player could see conflicting, what
// stalled on first use, which stage costs remain, and what this run did not measure.
export function summarizeReleaseEvidence(report = {}, { conflicts = [] } = {}) {
  const warnings = Array.isArray(report.consoleWarnings) ? report.consoleWarnings : [];
  const timedOut = Array.isArray(report.loadReport?.timedOutStages) ? report.loadReport.timedOutStages : [];
  const unresolvedStageCosts = [];
  for (const [key, rows] of Object.entries(report.doorTimes ?? {})) {
    if (!key.endsWith('Stages') || !Array.isArray(rows)) continue;
    const door = key.slice(0, -'Stages'.length);
    for (const row of rows) {
      if (!row || typeof row.stage !== 'string' || !Number.isFinite(row.forS)) continue;
      if (row.forS >= 2) unresolvedStageCosts.push({ door, stage: row.stage, forS: row.forS });
    }
  }
  const firstUseStalls = [];
  for (const row of timedOut) {
    firstUseStalls.push({
      source: 'load-stage-timeout',
      stage: String(row?.stage ?? 'load-stage'),
      ms: Number.isFinite(row?.ms) ? row.ms : null,
    });
  }
  for (const row of warnings) {
    const text = String(row?.text ?? '');
    if (/first[- ]use|shader|upload|compile/i.test(text) && !/context restored/i.test(text)) {
      firstUseStalls.push({ source: 'console-warning', text: text.slice(0, 200) });
    }
  }
  const visibleConflicts = [...new Set([
    ...(Array.isArray(conflicts) ? conflicts : []),
    ...(Array.isArray(report.releaseEvidence?.playerVisibleConflicts) ? report.releaseEvidence.playerVisibleConflicts : []),
  ])];
  const unmeasured = [
    ...(report.sourceRoot === false ? ['gpu timing and shader-link counters are not exposed on the built player bundle; the source cadence run owns them'] : []),
    'frame pacing p95/p99 and active progress are measured by the source flight-cadence run, not this player journey',
  ];
  return {
    schema: 'spaceface.playerJourneyReleaseEvidence.v1',
    playerVisibleConflicts: visibleConflicts,
    firstUseStalls,
    unresolvedStageCosts,
    cleanTiming: {
      doorTimes: report.doorTimes ?? {},
      control: Array.isArray(report.controlTraces)
        ? report.controlTraces.map(row => ({
          door: row.door, passedAtMs: row.passedAtMs, onLine: row.onLine, lastAtMs: row.lastAtMs,
        }))
        : [],
    },
    closeUps: Array.isArray(report.frames) ? report.frames : [],
    unmeasured,
  };
}
