// Unit fixtures for the short player journey contract and the probe's no-boot
// failure handling. No browser, no build, no game boot.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  PLAYER_JOURNEY_ROWS,
  attemptStartupRecovery,
  evaluateContextRecovery,
  evaluateFlightResume,
  evaluateFocusChange,
  evaluateSecondEntryFreshness,
  findVisibleUiConflicts,
  planStartupRecovery,
  readPlayerJourneyUiState,
  summarizeReleaseEvidence,
  validatePlayerJourneyReport,
} from '../scripts/lib/playerJourney.mjs';
import { selectSwarmStarterAndGun } from '../scripts/player-truth/routes.mjs';

const PROBE = fileURLToPath(new URL('../scripts/probe-player-build.mjs', import.meta.url));
const WEB_ROOT = '/fixture/build/web';

function journeyReport(overrides = {}) {
  return {
    ok: true,
    scope: 'player-route',
    webRoot: WEB_ROOT,
    sourceRoot: false,
    chromiumHardware: true,
    chromiumSoftware: false,
    results: PLAYER_JOURNEY_ROWS.map(name => ({ name, pass: true, detail: `${name} fixture` })),
    doorTimes: { SWARMLaunchMs: 1200 },
    controlTraces: [{ door: 'SWARM', passedAtMs: 640, onLine: true, lastAtMs: 640 }],
    frames: ['01-title.png', '04-swarm-pause.png'],
    consoleWarnings: [],
    loadReport: { timedOutStages: [] },
    ...overrides,
  };
}

test('the journey contract keeps the door rows last and requires both modes plus recovery rows', () => {
  assert.equal(PLAYER_JOURNEY_ROWS.at(-1), 'ADVENTURE_CONTROL');
  for (const name of ['TITLE', 'SWARM_STARTER_SELECTED', 'SWARM_RUN_OVER', 'NO_CONSOLE_ERRORS', 'TITLE_RETURN', 'SWARM_RESUME',
    'SWARM_FOCUS', 'SWARM_GRAPHICS_RECOVERY', 'SWARM_AGAIN_FRESH',
    'SWARM_FLIGHT', 'SWARM_AGAIN_FLIGHT', 'ADVENTURE_FLIGHT', 'ADVENTURE_THRUST', 'ADVENTURE_CONTROL']) {
    assert.equal(PLAYER_JOURNEY_ROWS.filter(row => row === name).length, 1, name);
  }
});

test('a complete built-product report passes and carries its release evidence', () => {
  const result = validatePlayerJourneyReport(journeyReport(), { webRoot: WEB_ROOT });
  assert.equal(result.schema, 'spaceface.playerJourney.v1');
  assert.deepEqual(result.rows, [...PLAYER_JOURNEY_ROWS]);
  assert.equal(result.releaseEvidence.schema, 'spaceface.playerJourneyReleaseEvidence.v1');
  assert.ok(result.releaseEvidence.unmeasured.some(line => /gpu timing and shader-link counters/i.test(line)));
  assert.ok(result.releaseEvidence.unmeasured.some(line => /frame pacing p95\/p99/i.test(line)));
});

test('the gate judgment refuses a wrong root, source flags or any failed row', () => {
  const bad = [
    journeyReport({ ok: false }),
    journeyReport({ webRoot: '/other/build/web' }),
    journeyReport({ sourceRoot: true }),
    journeyReport({ chromiumHardware: false }),
    journeyReport({ chromiumSoftware: true }),
    journeyReport({ scope: 'swarm-again' }),
    journeyReport({ results: [...journeyReport().results, { name: 'FAILED', pass: false }] }),
    journeyReport({ results: 'not-an-array' }),
  ];
  for (const report of bad) {
    assert.throws(() => validatePlayerJourneyReport(report, { webRoot: WEB_ROOT }),
      /Invalid player-bundle report or wrong retail root/);
  }
  assert.throws(() => validatePlayerJourneyReport(null, { webRoot: WEB_ROOT }),
    /Invalid player-bundle report or wrong retail root/);
});

test('a missing or duplicate journey row is named, including the landing fixture partial report', () => {
  const missing = journeyReport({ results: journeyReport().results.filter(row => row.name !== 'SWARM_FOCUS') });
  assert.throws(() => validatePlayerJourneyReport(missing, { webRoot: WEB_ROOT }),
    /Missing or duplicate player check SWARM_FOCUS/);
  const duplicate = journeyReport({ results: [...journeyReport().results, { name: 'TITLE', pass: true }] });
  assert.throws(() => validatePlayerJourneyReport(duplicate, { webRoot: WEB_ROOT }),
    /Missing or duplicate player check TITLE/);
  const partial = journeyReport({ results: journeyReport().results.slice(0, -1) });
  assert.throws(() => validatePlayerJourneyReport(partial, { webRoot: WEB_ROOT }),
    /Missing or duplicate player check ADVENTURE_CONTROL/);
  const noStarter = journeyReport({ results: journeyReport().results.filter(row => row.name !== 'SWARM_STARTER_SELECTED') });
  assert.throws(() => validatePlayerJourneyReport(noStarter, { webRoot: WEB_ROOT }),
    /Missing or duplicate player check SWARM_STARTER_SELECTED/);
});

test('a missing admission recovery retries once with public controls, then refuses', () => {
  const failure = { code: 'OPENING_ADMISSION', stage: 'admission', message: 'missing admission', retryable: true };
  assert.deepEqual(planStartupRecovery({}), { action: 'continue', reason: 'no startup failure' });
  const first = planStartupRecovery({ failure });
  assert.equal(first.action, 'retry');
  assert.match(first.reason, /opening_admission|OPENING_ADMISSION|admission/i);
  const second = planStartupRecovery({ failure, recoveryAttempted: true });
  assert.equal(second.action, 'fail');
  assert.match(second.reason, /again after Retry/);
  assert.match(second.reason, /admission/);
});

function startupRecoveryRig({
  observation, secondObservation = null, verifyFlightAdapter = true, door = 'SWARM',
  clickResult = true, clickError = null, waitError = null,
} = {}) {
  const rig = { clicks: 0, waits: 0, waitArgs: [], rows: [], traces: [], clock: 1000 };
  rig.args = {
    observation,
    door,
    verifyFlightAdapter,
    clickRetry: async () => {
      rig.clicks += 1;
      if (clickError) throw clickError;
      return clickResult;
    },
    waitForLaunch: async (retrySince) => {
      rig.waits += 1;
      rig.waitArgs.push(retrySince);
      rig.clock += 1500;
      if (waitError) throw waitError;
      return secondObservation;
    },
    record: (name, pass, detail) => rig.rows.push({ name, pass, detail }),
    trace: message => rig.traces.push(message),
    now: () => rig.clock,
  };
  return rig;
}

const FIRST_FAILURE_OBSERVATION = {
  startupFailure: { stage: 'admission', code: 'OPENING_ADMISSION', message: 'missing admission' },
};

test('startup recovery leaves a clean launch untouched', async () => {
  const clean = { opening: 'clean' };
  const rig = startupRecoveryRig({ observation: clean, secondObservation: { opening: 'other' } });
  assert.equal(await attemptStartupRecovery(rig.args), clean);
  assert.equal(rig.clicks, 0);
  assert.equal(rig.waits, 0);
  assert.deepEqual(rig.rows, []);
  assert.deepEqual(rig.traces, []);
});

test('startup recovery leaves a failure untouched when the flight adapter is off', async () => {
  const rig = startupRecoveryRig({
    observation: FIRST_FAILURE_OBSERVATION, verifyFlightAdapter: false,
    secondObservation: { opening: 'clean' },
  });
  assert.equal(await attemptStartupRecovery(rig.args), FIRST_FAILURE_OBSERVATION);
  assert.equal(rig.clicks, 0);
  assert.equal(rig.waits, 0);
  assert.deepEqual(rig.rows, []);
});

test('startup recovery records an unavailable Retry button once and does not wait', async () => {
  const rig = startupRecoveryRig({ observation: FIRST_FAILURE_OBSERVATION, clickResult: false });
  assert.equal(await attemptStartupRecovery(rig.args), FIRST_FAILURE_OBSERVATION);
  assert.equal(rig.clicks, 1);
  assert.equal(rig.waits, 0);
  assert.equal(rig.rows.length, 1);
  assert.equal(rig.rows[0].name, 'STARTUP_RECOVERY');
  assert.equal(rig.rows[0].pass, false);
  assert.match(rig.rows[0].detail, /admission\/OPENING_ADMISSION/);
  assert.match(rig.rows[0].detail, /Retry button unavailable/);
});

test('startup recovery records the actual click failure once and does not wait', async () => {
  const rig = startupRecoveryRig({
    observation: FIRST_FAILURE_OBSERVATION, clickError: new Error('click exploded 42'),
  });
  assert.equal(await attemptStartupRecovery(rig.args), FIRST_FAILURE_OBSERVATION);
  assert.equal(rig.clicks, 1);
  assert.equal(rig.waits, 0);
  assert.equal(rig.rows.length, 1);
  assert.equal(rig.rows[0].pass, false);
  assert.match(rig.rows[0].detail, /admission\/OPENING_ADMISSION/);
  assert.match(rig.rows[0].detail, /Retry click failed: click exploded 42/);
  assert.ok(rig.traces.some(message => /Retry click failed: click exploded 42/.test(message)));
});

test('startup recovery returns the recovered flight with exactly one passing row', async () => {
  const recovered = { opening: 'clean-after-retry' };
  const rig = startupRecoveryRig({ observation: FIRST_FAILURE_OBSERVATION, secondObservation: recovered });
  const result = await attemptStartupRecovery(rig.args);
  assert.equal(result, recovered);
  assert.equal(rig.clicks, 1);
  assert.equal(rig.waits, 1);
  assert.deepEqual(rig.waitArgs, [1000]);
  assert.deepEqual(rig.rows, [{
    name: 'STARTUP_RECOVERY', pass: true,
    detail: 'Retry recovered SWARM from admission/OPENING_ADMISSION in 1.5 s',
  }]);
  // The returned clean observation is what the probe reveal path and its
  // existing control checks continue with.
  assert.equal(result.startupFailure, undefined);
  assert.equal(evaluateFlightResume({ pauseVisible: false, screensHidden: true,
    speedBefore: 12, speedAfter: 34, thrustOnLine: true }).pass, true);
});

test('startup recovery names the different second failure, not the first', async () => {
  const second = {
    startupFailure: { stage: 'residency', code: 'RESIDENCY_LOST', message: 'second exploded' },
  };
  const rig = startupRecoveryRig({ observation: FIRST_FAILURE_OBSERVATION, secondObservation: second });
  await assert.rejects(attemptStartupRecovery(rig.args), error => {
    assert.match(error.message, /Loading interrupted after Retry/);
    assert.match(error.message, /launch failed again after Retry at residency \(RESIDENCY_LOST\)/);
    assert.match(error.message, /first: admission\/OPENING_ADMISSION/);
    assert.match(error.message, /second: residency\/RESIDENCY_LOST/);
    assert.match(error.message, /second exploded/);
    return true;
  });
  assert.equal(rig.clicks, 1);
  assert.equal(rig.waits, 1);
  assert.deepEqual(rig.waitArgs, [1000]);
  assert.equal(rig.rows.length, 1);
  assert.equal(rig.rows[0].name, 'STARTUP_RECOVERY');
  assert.equal(rig.rows[0].pass, false);
  assert.match(rig.rows[0].detail, /first: admission\/OPENING_ADMISSION/);
  assert.match(rig.rows[0].detail, /second: residency\/RESIDENCY_LOST/);
  assert.match(rig.rows[0].detail, /second exploded/);
});

test('startup recovery records a rejected second wait with its cause and rethrows it', async () => {
  const sentinel = new Error('launch wait timed out');
  const rig = startupRecoveryRig({ observation: FIRST_FAILURE_OBSERVATION, waitError: sentinel });
  await assert.rejects(attemptStartupRecovery(rig.args), error => error === sentinel);
  assert.equal(rig.clicks, 1);
  assert.equal(rig.waits, 1);
  assert.deepEqual(rig.waitArgs, [1000]);
  assert.equal(rig.rows.length, 1);
  assert.equal(rig.rows[0].name, 'STARTUP_RECOVERY');
  assert.equal(rig.rows[0].pass, false);
  assert.match(rig.rows[0].detail, /admission\/OPENING_ADMISSION/);
  assert.match(rig.rows[0].detail, /launch wait timed out/);
});

test('a resumed pause returns control with the same thrust line', () => {
  const pass = evaluateFlightResume({ pauseVisible: false, screensHidden: true,
    speedBefore: 12, speedAfter: 34, thrustOnLine: true });
  assert.equal(pass.pass, true);
  assert.match(pass.detail, /12 → 34/);
  for (const bad of [
    { pauseVisible: true, screensHidden: true, speedBefore: 12, speedAfter: 34, thrustOnLine: true },
    { pauseVisible: false, screensHidden: false, speedBefore: 12, speedAfter: 34, thrustOnLine: true },
    { pauseVisible: false, screensHidden: true, speedBefore: 12, speedAfter: 12, thrustOnLine: false },
    { pauseVisible: false, screensHidden: true, speedBefore: 34, speedAfter: 30, thrustOnLine: true },
  ]) {
    assert.equal(evaluateFlightResume(bad).pass, false, JSON.stringify(bad));
  }
});

test('a focus change shows the pause plate, clears it on input and restores control', () => {
  const pass = evaluateFocusChange({ plateVisibleOnLoss: true, plateText: 'Paused',
    heldSpeedSteady: true, plateVisibleAfterInput: false, screensHiddenAfterInput: true,
    speedBefore: 20, speedAfter: 45, thrustOnLine: true });
  assert.equal(pass.pass, true);
  assert.match(pass.detail, /input cleared it/);
  for (const bad of [
    { plateVisibleOnLoss: true, heldSpeedSteady: false, plateVisibleAfterInput: false, screensHiddenAfterInput: true,
      speedBefore: 20, speedAfter: 45, thrustOnLine: true },
    { plateVisibleOnLoss: false, heldSpeedSteady: true, plateVisibleAfterInput: false, screensHiddenAfterInput: true,
      speedBefore: 20, speedAfter: 45, thrustOnLine: true },
    { plateVisibleOnLoss: true, heldSpeedSteady: true, plateVisibleAfterInput: true, screensHiddenAfterInput: true,
      speedBefore: 20, speedAfter: 45, thrustOnLine: true },
    { plateVisibleOnLoss: true, heldSpeedSteady: true, plateVisibleAfterInput: false, screensHiddenAfterInput: false,
      speedBefore: 20, speedAfter: 45, thrustOnLine: true },
    { plateVisibleOnLoss: true, heldSpeedSteady: true, plateVisibleAfterInput: false, screensHiddenAfterInput: true,
      speedBefore: 20, speedAfter: 18, thrustOnLine: false },
  ]) {
    assert.equal(evaluateFocusChange(bad).pass, false, JSON.stringify(bad));
  }
});

test('a second entry starts without the finished run state left on screen', () => {
  const clean = { titleVisible: false, hudVisible: true, screensHidden: true, pauseVisible: false,
    runOverVisible: false, focusPlateVisible: false, worldHoldVisible: false, bootOverlayVisible: false };
  assert.equal(evaluateSecondEntryFreshness(clean).pass, true);
  for (const stale of ['titleVisible', 'pauseVisible', 'runOverVisible', 'focusPlateVisible',
    'worldHoldVisible', 'bootOverlayVisible']) {
    assert.equal(evaluateSecondEntryFreshness({ ...clean, [stale]: true }).pass, false, stale);
  }
  assert.equal(evaluateSecondEntryFreshness({ ...clean, screensHidden: false }).pass, false);
  assert.equal(evaluateSecondEntryFreshness({ ...clean, hudVisible: false }).pass, false);
  assert.match(evaluateSecondEntryFreshness({ ...clean, runOverVisible: true }).detail, /Run over/);
});

test('a lost graphics context must be explicitly unavailable or recover to a moving picture and control', () => {
  const recovered = { extensionAvailable: true, lost: true, restored: true, contextLost: false,
    worldHoldVisible: false, screensHidden: true, speedBefore: 8, speedAfter: 31, thrustOnLine: true,
    frameNonblank: true, frameMoving: true, elapsedMs: 4200 };
  const pass = evaluateContextRecovery(recovered);
  assert.equal(pass.pass, true);
  assert.match(pass.detail, /4200 ms/);
  const unavailable = evaluateContextRecovery({ extensionAvailable: false, reason: 'extension removed' });
  assert.equal(unavailable.pass, false);
  assert.match(unavailable.detail, /WEBGL_lose_context unavailable: extension removed/);
  for (const bad of [
    { ...recovered, lost: false },
    { ...recovered, restored: false },
    { ...recovered, contextLost: true },
    { ...recovered, worldHoldVisible: true },
    { ...recovered, screensHidden: false },
    { ...recovered, speedAfter: 8, thrustOnLine: false },
    { ...recovered, frameNonblank: false },
    { ...recovered, frameMoving: false },
    { ...recovered, pictureErrors: ['08-swarm-recovered-a.png: timeout'] },
  ]) {
    assert.equal(evaluateContextRecovery(bad).pass, false, JSON.stringify(bad));
  }
});

test('player-visible conflicts name contradictory overlays only', () => {
  const flight = { titleVisible: false, hudVisible: true, screensHidden: true, pauseVisible: false,
    runOverVisible: false, focusPlateVisible: false, worldHoldVisible: false, bootOverlayVisible: false };
  assert.deepEqual(findVisibleUiConflicts(flight), []);
  assert.deepEqual(findVisibleUiConflicts({ ...flight, pauseVisible: true, runOverVisible: true }),
    ['pause sheet and Run over plate visible together']);
  assert.deepEqual(findVisibleUiConflicts({ ...flight, focusPlateVisible: true, pauseVisible: true }),
    ['focus-loss plate visible over another overlay']);
  assert.deepEqual(findVisibleUiConflicts({ ...flight, titleVisible: true }),
    ['title and flight HUD visible together']);
  assert.deepEqual(findVisibleUiConflicts({ ...flight, worldHoldVisible: true, runOverVisible: true }),
    ['world-hold plate visible over another overlay']);
});

test('release evidence records conflicts, first-use stalls, stage costs and what was not measured', () => {
  const report = journeyReport({
    doorTimes: {
      SWARMLaunchMs: 1200,
      SWARMStages: [
        { stage: 'loading', atS: 0, forS: 0.4 },
        { stage: 'residency', atS: 0.4, forS: 3.2 },
      ],
      ADVENTUREStages: [{ stage: 'adventure-cook', atS: 0, forS: 2.0 }],
    },
    consoleWarnings: [
      { text: '[render] WebGL context restored — rebuilding GPU resources' },
      { text: '[render] first-use shader link during flight' },
    ],
    loadReport: { timedOutStages: [{ stage: 'authored-library', ms: 20000, pending: { admission: 1 } }] },
  });
  const evidence = summarizeReleaseEvidence(report, { conflicts: ['swarm-reveal: Run over plate visible during flight'] });
  assert.deepEqual(evidence.playerVisibleConflicts, ['swarm-reveal: Run over plate visible during flight']);
  assert.deepEqual(evidence.firstUseStalls, [
    { source: 'load-stage-timeout', stage: 'authored-library', ms: 20000 },
    { source: 'console-warning', text: '[render] first-use shader link during flight' },
  ]);
  assert.deepEqual(evidence.unresolvedStageCosts, [
    { door: 'SWARM', stage: 'residency', forS: 3.2 },
    { door: 'ADVENTURE', stage: 'adventure-cook', forS: 2 },
  ]);
  assert.deepEqual(evidence.cleanTiming.control, [{ door: 'SWARM', passedAtMs: 640, onLine: true, lastAtMs: 640 }]);
  assert.deepEqual(evidence.closeUps, ['01-title.png', '04-swarm-pause.png']);
  assert.equal(evidence.unmeasured.length, 2);
});

test('the player-visible UI reader reports a live flight and stale overlay fixtures', (t) => {
  const box = (options = {}) => ({
    style: { display: 'block', visibility: 'visible', opacity: '1' },
    getClientRects: () => [1], getAttribute: () => null, ...options,
  });
  let elements = {};
  const previous = { document: globalThis.document, getComputedStyle: globalThis.getComputedStyle };
  globalThis.document = {
    getElementById: id => elements[`#${id}`] ?? null,
    querySelector: selector => elements[selector] ?? null,
  };
  globalThis.getComputedStyle = el => el.style;
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });

  const liveFlight = () => ({
    '#hud': box(),
    '#screens': box({ getAttribute: name => (name === 'aria-hidden' ? 'true' : null) }),
    '#boot-overlay': box({ classList: { contains: () => true } }),
  });
  elements = liveFlight();
  const clean = readPlayerJourneyUiState();
  assert.deepEqual(clean, {
    titleVisible: false, hudVisible: true, screensHidden: true, pauseVisible: false,
    runOverVisible: false, focusPlateVisible: false, worldHoldVisible: false, bootOverlayVisible: false,
  });
  assert.equal(evaluateSecondEntryFreshness(clean).pass, true);

  // Stale state on the second entry: the finished Run over plate and focus plate linger.
  elements = { ...liveFlight(),
    '.sf-runover': box(), '#sf-focus-pause': box(), '#sf-world-hold': box() };
  const stale = readPlayerJourneyUiState();
  assert.equal(stale.runOverVisible, true);
  assert.equal(stale.focusPlateVisible, true);
  assert.equal(stale.worldHoldVisible, true);
  const verdict = evaluateSecondEntryFreshness(stale);
  assert.equal(verdict.pass, false);
  assert.match(verdict.detail, /Run over/);
  assert.ok(findVisibleUiConflicts({ ...stale, pauseVisible: true }).length > 0);

  // A hit-hidden HUD and an open loading overlay are visible facts, not passes.
  elements = {
    ...liveFlight(),
    '#hud': box({ getAttribute: name => (name === 'aria-hidden' ? 'true' : null) }),
    '#boot-overlay': box({ classList: { contains: () => false }, style: { display: 'flex' } }),
  };
  const loading = readPlayerJourneyUiState();
  assert.equal(loading.hudVisible, false);
  assert.equal(loading.bootOverlayVisible, true);
});

test('the same root in relative and absolute form passes; a different root still refuses', () => {
  const absolute = join(process.cwd(), 'build', 'web');
  const report = journeyReport({ webRoot: absolute });
  assert.equal(validatePlayerJourneyReport(report, { webRoot: 'build/web' }).schema, 'spaceface.playerJourney.v1');
  assert.throws(() => validatePlayerJourneyReport(report, { webRoot: 'build/web-other' }),
    /Invalid player-bundle report or wrong retail root/);
});

test('a relative report root refuses even when it resolves to the judged root', () => {
  const absolute = join(process.cwd(), 'build', 'web');
  for (const relativeRoot of ['build/web', '.', './build/web']) {
    assert.throws(() => validatePlayerJourneyReport(journeyReport({ webRoot: relativeRoot }), { webRoot: absolute }),
      /Invalid player-bundle report or wrong retail root/, relativeRoot);
  }
});

// The starter-yard steps were the retail boot gate's private Swarm route (moved here
// under GATE-15: one journey, one door implementation in player-truth/routes.mjs).
// This fixture drives that real helper through a fake page, exactly as the probe calls it.
function swarmYardRig({ walkChanges = true } = {}) {
  let starterId = 'starter_wasp';
  let gunDefId = 'wpn_autocannon_s';
  const actions = [];
  const hitch = 'button[data-starter-id="starter_hitch"]';
  const shipControls = new Map([
    [hitch, {
      click: async () => { starterId = 'starter_hitch'; actions.push('click Hitch'); },
      press: async (key) => {
        assert.deepEqual([key, starterId], ['Enter', 'starter_mule']);
        starterId = 'starter_hitch'; actions.push('press Hitch');
      },
    }],
    [`${hitch}[aria-pressed="true"]`, { waitFor: async () => assert.equal(starterId, 'starter_hitch') }],
    ['button[data-starter-id][aria-pressed="true"]', {
      press: async (key) => {
        assert.deepEqual([key, starterId], ['ArrowRight', 'starter_hitch']);
        if (walkChanges) starterId = 'starter_mule';
        actions.push('step yard');
      },
      getAttribute: async (name) => { assert.equal(name, 'data-starter-id'); return starterId; },
    }],
  ]);
  const gunRow = {
    locator(selector) {
      assert.equal(selector, '[role="radio"][aria-checked="true"]');
      return { getAttribute: async (name) => { assert.equal(name, 'data-value'); return gunDefId; } };
    },
    getByRole(role, { name }) {
      assert.deepEqual([role, name], ['button', 'Next starting gun']);
      return { click: async () => { gunDefId = 'wpn_pulse_laser_s'; actions.push('pick gun'); } };
    },
  };
  const front = {
    waitFor: async ({ state }) => assert.equal(state, 'visible'),
    locator(selector) { assert.equal(selector, '[data-pick="gun"]'); return gunRow; },
    getByRole(role, { name }) {
      assert.deepEqual([role, name], ['region', 'Choose your ship']);
      return { locator: selector => shipControls.get(selector) };
    },
  };
  const page = { locator(selector) {
    assert.equal(selector, '[data-screen="crucible"][data-door-view="play"] .sf-play');
    return front;
  } };
  return { page, actions };
}

test('the Swarm door yard picks the default starter and changes the starting gun', async () => {
  const { page, actions } = swarmYardRig();
  const setup = await selectSwarmStarterAndGun(page, { timeoutMs: 1_000 });
  assert.deepEqual(actions, ['click Hitch', 'step yard', 'press Hitch', 'pick gun']);
  assert.deepEqual(setup, { starterId: 'starter_hitch', hullId: 'ship_kestrel', gunDefId: 'wpn_pulse_laser_s' });
});

test('a yard that does not walk on ArrowRight refuses instead of launching the wrong starter', async () => {
  const { page, actions } = swarmYardRig({ walkChanges: false });
  await assert.rejects(selectSwarmStarterAndGun(page, { timeoutMs: 1_000 }),
    /Ship ArrowRight did not select the next starter/);
  assert.deepEqual(actions, ['click Hitch', 'step yard']);
});

test('the probe runner prints its usage and refuses bad arguments before touching the lock or output', () => {
  const help = spawnSync(process.execPath, [PROBE, '--help'], { encoding: 'utf8', timeout: 20_000 });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /Usage: node scripts\/probe-player-build\.mjs/);

  const cwd = mkdtempSync(join(tmpdir(), 'player-journey-cli-'));
  try {
    const refused = spawnSync(process.execPath, [PROBE, '--adventure-only', '--label=never-created'],
    { cwd, encoding: 'utf8', timeout: 20_000 });
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /--adventure-only requires --route-only/);
  assert.equal(existsSync(join(cwd, '.devshots')), false, 'a refused launch writes nothing');
  assert.equal(existsSync(join(cwd, 'scripts')), false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
