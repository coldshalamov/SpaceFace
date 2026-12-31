#!/usr/bin/env node
import assert from 'node:assert/strict';
import { captureStartupFailureDiagnostics, observeStartupFailureEvents } from './lib/startup-failure-diagnostics.mjs';

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createConnection, createServer as createNetServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { waitForAuthoredAssetDeadline } from './lib/authoredAssetDeadline.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const WIDTH = 1440;
const HEIGHT = 900;
const SHOT = process.env.SF_ASSETS_LIVE_SHOT || '.devshots/authored-assets-live.jpg';
const DEFAULT_SHOT = process.env.SF_ASSETS_LIVE_DEFAULT_SHOT || '.devshots/authored-assets-live-default-view.jpg';
// The approach leg's own frame. A hub that authored 1347 WU away and one that never loaded are the
// same empty picture in `SHOT`; this is the one that has Helios in it.
const APPROACH_SHOT = process.env.SF_ASSETS_LIVE_APPROACH_SHOT || '.devshots/authored-assets-live-helios-approach.jpg';
const REPORT = process.env.SF_ASSETS_LIVE_REPORT || '';
const LOG = process.env.SF_ASSETS_LIVE_LOG || '';
const REQUIRED_PLAYER_MODULAR_SLOTS = ['hull', 'cockpit', 'engine', 'weapon', 'pod', 'gear', 'greeble'];
// A complete whole-ship body owns its visible hardpoints, pods, gear, and greebles inside the hull
// record. Requiring modular duplicates here would stack old hardware on the production body.
const REQUIRED_PLAYER_WHOLE_SHIP_SLOTS = ['hull'];
const MIN_AUTHORED_SHIPS = 3;
const RELEASE_PART_ROOT = 'assets/ships/release/parts/';
const AUTHORED_BODY_PROOF = Object.freeze({
  minSurfaceCount: 1,
  minRadiusRatio: 0.20,
  minDiagonalRatio: 0.50,
  minBodyToReadabilityDiagonalRatio: 0.35,
});
// Must exceed main.js' authored-visual startup wait so this probe observes the same no-fallback
// default path instead of racing the loading gate. That gate is INITIAL_AUTHORED_VISUAL_TIMEOUT_MS
// (180 s) plus the 30 s retry window, and on the software-GL CI runner (SwiftShader — no
// KHR_parallel_shader_compile) the serial shader compiles stretch it further. D224: the old 90 s
// default sat BELOW the gate it is supposed to out-wait, so a poll issued near the stage edge
// inherited only seconds of the CDP stage deadline and failed "no CDP reply" while the game was
// still legitimately staging. 240 s clears the game's own worst case with margin; every assertion
// after the wait is unchanged.
const PLAYABLE_TIMEOUT_MS = readPositiveIntArg('--playable-timeout', Number(process.env.SF_ASSETS_LIVE_TIMEOUT_MS) || 240000);
// Helios is a 79 MB source place (89.7 MB render package), the largest authored body in the tree,
// and it streams after the control handoff rather than blocking it. It gets the same 90 s the ship
// gate gets, as its own budget rather than a share of one.
const CRITICAL_STATION_TIMEOUT_MS = readPositiveIntArg('--critical-station-timeout', Number(process.env.SF_ASSETS_LIVE_STATION_TIMEOUT_MS) || 90000);
// Standoff for the approach leg. Inside the opening-composition envelope (`tableOpeningCompositionWu`
// is derived from the 144 WU chase zoom) so the residency policy genuinely owes us the authored
// body, and outside the hub's own footprint so the pose is somewhere a player could actually sit
// rather than inside the station's collision proxy.
const HELIOS_APPROACH_STANDOFF_WU = readPositiveIntArg('--helios-standoff', Number(process.env.SF_ASSETS_LIVE_HELIOS_STANDOFF_WU) || 110);
// The approach leg's own budget, and the reason it does not share the ships' gate. Measured both ways on
// 2026-09-06: on a quiet machine Helios reached `authored` inside 45 s and rendered (see
// APPROACH_SHOT); with four other lanes building, the same route was still `assetState: "loading"`
// when 45 s expired. `loading` is the streamer working, not a defect -- this is 89.7 MB, four times
// the next largest package in the tree -- so the budget is sized to the asset rather than inherited
// from a gate that decodes ships. It is deliberately NOT unbounded: a station the policy never
// requests stays `missing-mesh` forever and still fails here, which is the regression that matters.
const HELIOS_APPROACH_TIMEOUT_MS = readPositiveIntArg('--helios-approach-timeout', Number(process.env.SF_ASSETS_LIVE_HELIOS_TIMEOUT_MS) || 150000);
// How long the debug runtime itself may take to appear. This is a liveness wait on the harness --
// "has the page booted at all" -- not one of the probe's quality gates. That asymmetry matters on
// a slow driver: this machine reaches `SF` ready at 15120 ms measured, so a hardcoded 15000 ms
// aborted the whole acceptance run 120 ms early, before a single asset had been examined.
// D224 widened the default 45 s -> 90 s for the same serial-route reason as the mission-handoff
// boot allowance; the env knob still sets it per route.
const BOOT_READY_TIMEOUT_MS = readPositiveIntArg('--boot-timeout', Number(process.env.SF_ASSETS_LIVE_BOOT_TIMEOUT_MS) || 90000);
// D224 serial-route allowance: the authored-ship admission gate and the report stage both poll CDP
// through the same serial shader-compile drain, so stage deadlines sized for a faster host surface
// as "no CDP reply" slivers instead of the stage's own verdict. Bounded, env-overridable, and the
// admission verdicts (authored ship counts, presentationUnknownCount) are unchanged.
const AUTHORED_SHIP_TIMEOUT_MS = readPositiveIntArg('--ship-admission-timeout', Number(process.env.SF_ASSETS_LIVE_ADMISSION_TIMEOUT_MS) || 90000);
const AUTHORED_REPORT_TIMEOUT_MS = readPositiveIntArg('--ship-report-timeout', Number(process.env.SF_ASSETS_LIVE_REPORT_TIMEOUT_MS) || 90000);
// Post-flight liveness poll: the sim ticks on its own lane, but reading the counter is a
// main-thread evaluate that queues behind the same compile stalls. D224 — was 10 s.
const GAMEPLAY_TICKS_TIMEOUT_MS = 30000;
const CDP_REQUEST_TIMEOUT_MS = 45000;
// The live loader deduplicates by URL+slot and already bounds worker decode concurrency through
// its shared budget. Probe independent optional catalog entries in small batches so the passive
// inventory does not spend the whole absolute report deadline serializing 119 admissions.
const AUTHORED_CATALOG_CONCURRENCY = 4;
const FAILURE_DIAGNOSTICS_TIMEOUT_MS = 10000;
const CHROME_PROFILE_PREFIX = 'spaceface-authored-assets-live-';
const AUTHORED_PROBE_SOURCE_FILES = Object.freeze([
  'src/render/partsLibrary.js',
  'src/render/renderer.js',
  'src/render/assetLoader.js',
  'src/render/assetIndex.js',
  'src/render/rigidOpaqueBatchPolicy.js',
  'src/render/materialBatchKey.js',
  'assets/ships/render-packages/pilots.json',
  'scripts/probe-authored-assets-live.mjs',
  'scripts/lib/startup-failure-diagnostics.mjs',
]);

// Declared here, beside the source-file list it extends, because runAuthoredAssetsLiveProbe()
// runs during module evaluation -- a const further down the file is still in its temporal
// dead zone by the time the provenance check reads it.
// Directory prefixes are for trees the probe wholly depends on. src/systems is NOT one:
// world.js places the stations and genuinely matters, but a sibling module another lane is
// still writing cannot change asset admission, and blocking on it recreates the overbroad
// gate this replaced. So the directory goes by prefix only where every file counts, and
// src/systems contributes exactly the one file that does.
const PROBE_RELEVANT_PREFIXES = Object.freeze(['assets/', 'src/render/', 'src/core/']);
const PROBE_RELEVANT_EXTRA_FILES = Object.freeze(['src/systems/world.js']);

export async function runAuthoredAssetsLiveProbe() {
const candidate = collectAuthoredProbeCandidateIdentity();
// A pull_request run checks out the ephemeral merge ref: HEAD is the merge of the PR
// branch with master, never equal to the master tip. The evidence still binds the same
// content whenever origin/master is an ancestor of HEAD — anything else is a candidate
// this gate has not seen.
if (candidate.head !== candidate.originMaster) {
  const mergeRef = spawnSync('git', ['merge-base', '--is-ancestor', candidate.originMaster, candidate.head],
    { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  assert.equal(mergeRef.status, 0,
    `authored batching evidence requires HEAD == origin/master (or the PR merge ref of it): ${JSON.stringify(candidate)}`);
}
if (candidate.worktreeStatus.length) {
  console.warn('[authored-assets] measuring the identified working-tree candidate; relevant edits are recorded and checked for changes during the probe.');
}

let server = null;
let chrome = null;
let ws = null;
let cdp = null;
let debugPort = null;
let output = null;
let runError = null;
let cleanupProof = null;
let shipCoverageView = null;
let stage = 'server readiness';
let failureStage = null;
const enterStage = (label, timeoutMs) => {
  stage = label;
  console.log(`[authored-assets] ${label}`);
  cdp?.setStage(label, timeoutMs);
};
const profileDir = mkdtempSync(join(tmpdir(), CHROME_PROFILE_PREFIX));

try {
  enterStage('server readiness');
  server = await startFreshServer();
  await server.ready;
  debugPort = await findFreePort(9801);
  enterStage('Chrome launch and CDP connection');
  chrome = await spawnChrome(debugPort, profileDir);
  cdp = await connectCdp(debugPort);
  ws = cdp.ws;

  enterStage('CDP setup');
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: "try { sessionStorage.setItem('sf.cinematicSeen', '1'); } catch (_) {}",
  });

  const pageIssues = collectPageIssues(cdp);
  const probeRoute = withDebugFlight(server.baseUrl);
  enterStage('page navigation');
  await cdp.send('Page.navigate', { url: probeRoute });
  enterStage('debug runtime boot', BOOT_READY_TIMEOUT_MS);
  try {
    await waitFor(cdp, isBootReady, BOOT_READY_TIMEOUT_MS, 'SpaceFace debug runtime');
  } catch (err) {
    const issues = pageIssues ? pageIssues.errorIssues() : [];
    throw new Error(`${err.message}; pageIssues=${JSON.stringify(issues)}`);
  }
  enterStage('startup trace and seeded game intent');
  // Title already owns these renderer modules. Bind the reader now, before
  // five dynamic imports can consume the one eligible in-flight picture.
  const [preparedReaderId] = await Promise.all([prepareLiveShipReader(cdp), installStartupTrace(cdp)]);

  await evalVoid(cdp, `(() => {
    try { window.__SF_STARTUP_FAILURE_OBSERVER__ = (${observeStartupFailureEvents.toString()})(window.SF); } catch (_) {}
    window.SF.bus.emit('game:new', { name: 'Authored Asset Live Probe', seed: 47 });
    window.SF.bus.emit('ui:closeAll', {});
  })()`);
  let playable;
  try {
    enterStage('seeded flight session', PLAYABLE_TIMEOUT_MS);
    playable = await waitFor(cdp, isPlayable, PLAYABLE_TIMEOUT_MS, 'seeded flight session');
  } catch (error) {
    enterStage('startup failure diagnostics', FAILURE_DIAGNOSTICS_TIMEOUT_MS);
    // Capture the gate before the more expensive authored report can advance it.
    const gateDiagnostics = await evalJson(cdp, `(${captureStartupFailureDiagnostics.toString()})(window.SF, window.__SF_STARTUP_FAILURE_OBSERVER__)`)
      .catch(() => ({ unavailable: true }));
    const startupReport = await collectAuthoredReport(cdp).catch((reportError) => ({
      error: reportError && reportError.message ? reportError.message : String(reportError),
    }));
    const startupTrace = await getStartupTrace(cdp).catch(() => []);
    const liveReadiness = await evalJson(cdp, `(() => { try { return window.SF && window.SF.authoredVisualReadiness ? window.SF.authoredVisualReadiness() : null; } catch (e) { return { evalError: String(e && e.message || e) }; } })()`).catch((e) => ({ collectError: String(e && e.message || e) }));
    startupReport.liveReadiness = liveReadiness;
    startupReport.gateDiagnostics = gateDiagnostics;
    throw new Error(`seeded flight session did not become playable before authored asset proof: ${JSON.stringify(compactStartupFailure(startupReport, startupTrace, error, pageIssues), null, 2)}`);
  }
  const startTick = playable.tick;

  enterStage('authored ship admission');
  const report = await waitForAuthoredShips(cdp, { preparedReaderId, inPage: true, prepareCoverageView: async (budget) => {
    shipCoverageView = await establishAuthoredShipCoverageView(cdp, budget);
    return shipCoverageView;
  } });
  // The starting hub is the only station that blocks flight readiness (`flightReadySet.js`:
  // `selectPlacePackageLayer` -> GAMEPLAY_SHELL, and `isPlaceLayerBlockingFlightReady` blocks on
  // that layer alone). Every other place — Helios among them on this route — streams AFTER control
  // is handed over, by design: "far place detail streams afterward". So the ship gate returning is
  // not evidence that Helios has admitted, and asserting it in the same breath raced the streamer
  // rather than testing it. Helios gets its own budget, not a share of the ships'.
  //
  // This does not relax the bar: the assertion below still requires `authored`. It only stops the
  // probe from reading the clock before the work it is measuring can have happened.
  enterStage('critical station admission', CRITICAL_STATION_TIMEOUT_MS);
  const stationDeadline = await waitForAuthoredAssetDeadline({
    timeoutMs: CRITICAL_STATION_TIMEOUT_MS,
    pollIntervalMs: 100,
    onPoll: () => forceShipRender(cdp),
    sample: () => collectCriticalStationSnapshot(cdp),
    // Settle, rather than wait out an admission the residency policy forbids: hold only while a
    // station is on screen without its authored body, which is the transient this probe exists to
    // catch. On a route where the hubs are out of reach this returns on the first poll.
    isReady: (snapshot) => !!(snapshot && Array.isArray(snapshot.criticalStations)
      && snapshot.criticalStations.length > 0
      && snapshot.presentationUnknownCount === 0
      && snapshot.criticalStations.every((station) => (
        !station.presented || station.assetState === 'authored'
      ))),
  });
  const stationSnapshot = stationDeadline.passed
    ? stationDeadline.lastOnTimeSnapshot
    : stationDeadline.postDeadlineSnapshot || stationDeadline.lastOnTimeSnapshot;
  report.criticalStationDeadline = {
    passed: stationDeadline.passed,
    timeoutMs: CRITICAL_STATION_TIMEOUT_MS,
    elapsedMs: Math.round((stationDeadline.passedAtMs ?? stationDeadline.deadlineMs) - stationDeadline.gateStartMs),
    snapshot: stationSnapshot,
  };
  if (stationSnapshot && Array.isArray(stationSnapshot.criticalStations)) {
    report.criticalStations = stationSnapshot.criticalStations;
  }
  enterStage('advancing gameplay ticks', GAMEPLAY_TICKS_TIMEOUT_MS);
  await waitFor(cdp, () => getTick(cdp, startTick + 2), GAMEPLAY_TICKS_TIMEOUT_MS, 'advancing gameplay ticks');

  enterStage('expanded ship coverage screenshot and browser identity');
  await captureScreenshot(cdp, SHOT);
  const browserIdentity = await collectBrowserIdentity(cdp);

  const player = report.player;
  const startupTrace = await getStartupTrace(cdp);
  const badFlightSnapshots = startupTrace.filter((entry) => entry.mode === 'flight' && (
    entry.playerState !== 'authored'
    || entry.nonAuthored !== 0
    || entry.presentationUnknownCount !== 0
    || entry.criticalStations.some((station) => station.presented && station.assetState !== 'authored')
  ));
  assert.equal(report.mode, 'flight', 'live probe should be in playable flight mode');
  assert.deepEqual(badFlightSnapshots, [],
    `flight handoff may stream off-camera boundaries, but must never present unauthored ships or stations: ${JSON.stringify(badFlightSnapshots)}`);
  // WHY THIS IS NO LONGER "Helios must be authored".
  //
  // That assertion was written on 2026-07-19 (828db683) and was superseded by a deliberate
  // performance decision on 2026-08-21 (a5b5f587, "Eliminate first-picture render discovery
  // hitches"), which left this exact rule in `src/render/renderer.js` naming this station: the
  // loading path "no longer admits a far Helios place merely because it is the critical hub, so
  // shell-first startup does not pay its detail decode before flight". The residency helper it
  // leans on, `shouldKeepPersistentLandmarkResident`, arrived a week earlier in eae98414 ("draw and
  // mesh only the table plus a short approach runway").
  //
  // So on the seeded route the probe flies, the player spawns at the origin while Helios sits
  // 1347 WU away and Tethys 15855 WU away, against a table camera whose default zoom is 144. Both
  // are correctly unadmitted, and the old assertion was demanding that an 89.7 MB package be
  // decoded for a hub nobody can see -- the precise cost that commit removed. Measured here: a full
  // 45 s wait with forced renders never admitted either, because nothing ever asked for them.
  //
  // The guarantee worth keeping is the one about what the PLAYER SEES, and it survives intact: a
  // critical hub may be absent, but it may never stand on screen as a fallback box. Asserting that
  // also pins the residency rule in the other direction -- a regression that starts eagerly
  // admitting a far Helios re-introduces the startup hitch, and shows up here as a presented
  // station that has not finished authoring.
  //
  // The stronger bar -- that Helios's own package authors correctly when approached -- is real and
  // is NOT tested here any more; it needs a route that actually flies to the hub. Recorded rather
  // than quietly dropped.
  assert.ok(report.criticalStations.length > 0,
    `the live route must still carry the critical trade hubs: ${JSON.stringify(report.criticalStationDeadline, null, 2)}`);
  assert.deepEqual(
    report.criticalStations.filter((station) => station.presented && station.assetState !== 'authored'),
    [],
    `a critical hub may stream in late, but must never be presented unauthored: ${JSON.stringify(report.criticalStationDeadline, null, 2)}`,
  );

  // THE ROUTE THAT FLIES TO THE HUB -- closing the residual 97c6f807 recorded against itself.
  //
  // That commit retired "Helios must be authored" for the right reason (the residency policy
  // forbids admitting a hub 1347 WU away) and named the cost in the same breath: "the stronger bar
  // -- that Helios's own package authors correctly when approached -- is real and is NOT tested
  // here any more; it needs a route that actually flies to the hub."
  //
  // This is that route, and without it the suite has no coverage of the largest authored body in
  // the tree (79 MB source, 89.7 MB render package). The spawn-side gate above passes *because*
  // Helios is absent, so a package that could never author at all would read identically to a
  // healthy one. Approaching turns that silence into a measurement.
  //
  // Moving the player by pose is sanctioned rather than a write the sim undoes:
  // `_maybeResyncBodyPose` in `src/core/sg02DynamicBodyOwner.js` re-seats the Rapier body from
  // `entity.pos` whenever the two diverge beyond `POSE_RESYNC_EPS2`.
  enterStage('Helios approach pose');
  const approach = await approachCriticalStation(cdp, 'station_helios', HELIOS_APPROACH_STANDOFF_WU);
  assert.equal(approach.moved, true,
    `probe could not bring the player within streaming reach of Helios: ${JSON.stringify(approach)}`);
  enterStage('Helios approach admission', HELIOS_APPROACH_TIMEOUT_MS);
  const approachDeadline = await waitForAuthoredAssetDeadline({
    timeoutMs: HELIOS_APPROACH_TIMEOUT_MS,
    pollIntervalMs: 100,
    onPoll: () => forceShipRender(cdp),
    sample: () => collectCriticalStationSnapshot(cdp),
    isReady: (snapshot) => !!(snapshot && Array.isArray(snapshot.criticalStations)
      && snapshot.presentationUnknownCount === 0
      && snapshot.criticalStations.some((station) => (
        station.stationId === 'station_helios' && station.assetState === 'authored'
      ))),
  });
  const approachSnapshot = approachDeadline.passed
    ? approachDeadline.lastOnTimeSnapshot
    : approachDeadline.postDeadlineSnapshot || approachDeadline.lastOnTimeSnapshot;
  report.criticalStationApproach = {
    passed: approachDeadline.passed,
    standoffWu: HELIOS_APPROACH_STANDOFF_WU,
    timeoutMs: HELIOS_APPROACH_TIMEOUT_MS,
    elapsedMs: Math.round((approachDeadline.passedAtMs ?? approachDeadline.deadlineMs) - approachDeadline.gateStartMs),
    approach,
    snapshot: approachSnapshot,
  };
  enterStage('Helios approach screenshot');
  await captureScreenshot(cdp, APPROACH_SHOT);
  assert.ok(approachDeadline.passed,
    `Helios must finish authored admission once the player is inside ${HELIOS_APPROACH_STANDOFF_WU} WU: ${JSON.stringify(report.criticalStationApproach, null, 2)}`);
  assert.deepEqual(
    (approachSnapshot && approachSnapshot.criticalStations || [])
      .filter((station) => station.presented && station.assetState !== 'authored'),
    [],
    `an approached hub must never be presented unauthored: ${JSON.stringify(report.criticalStationApproach, null, 2)}`,
  );
  assert.ok(report.tick >= startTick, 'gameplay tick should be advancing after authored startup readiness');
  assert.ok(player, 'player ship should be present in the live scene');
  assert.equal(player.state, 'authored', 'player ship should be authored before playable flight starts');
  assert.equal(player.mode, 'release', 'player ship should use the default release authored-asset mode');
  assert.deepEqual(player.missingRequiredSlots, [],
    `player ship should expose required ${player.requiredSlotMode || 'authored'} GLB slots: ${(player.requiredPlayerSlots || REQUIRED_PLAYER_MODULAR_SLOTS).join(', ')}; loader=${JSON.stringify(report.loaderDiagnostics && report.loaderDiagnostics.failures || [])}`);
  assert.ok(!player.fallbackParts.includes('hull'),
    `player ship must not silently use a procedural hull fallback: ${JSON.stringify(player.fallbackParts)}`);
  assert.equal(player.authoredBodyProof && player.authoredBodyProof.ok, true,
    `player ship must have visible authored hull/body coverage, not only fragments or the readability shell: ${JSON.stringify(player.authoredBodyProof)}`);
  assert.deepEqual(player.slotUrlsMissingFromGraph, [],
    'player authoredSlots should correspond to live Object3D part URLs');
  assert.ok(report.authoredShipCount >= MIN_AUTHORED_SHIPS,
    `expected at least ${MIN_AUTHORED_SHIPS} authored live ships; got ${report.authoredShipCount}`);
  assert.equal(report.authoredShipCount, report.presentedShipCount,
    `every presented live ship should be authored in playable flight: ${JSON.stringify(report.ships.filter((ship) => ship.presented && ship.state !== 'authored').map(summarizeShip))}`);
  assert.deepEqual(report.ships.filter((ship) => ship.presented && !(ship.authoredBodyProof && ship.authoredBodyProof.ok)).map(summarizeShip), [],
    'all visibly presented live ships should include a main hull/body-sized authored surface');
  assert.deepEqual(report.ships.filter((ship) => ship.presented && ship.state === 'authored' && ship.mode !== 'release').map(summarizeShip), [],
    'all visibly presented authored ships should use release asset mode');
  // Off-camera roots may await, run, or retire an admission as their runway relevance changes.
  // A lifecycle cancellation is not a substituted hull; terminal content fallback stays a failure.
  assert.deepEqual(report.ships.filter((ship) => !ship.presented
    && !['awaiting-authored-admission', 'authored', 'loading', 'compiling-pipelines',
      'cancelled-before-load', 'orphaned-before-swap', 'orphaned-after-pipeline-compile'].includes(ship.state)).map(summarizeShip), [],
    'non-presented ship boundaries may wait for spatial admission but must not expose a fallback identity');
  assert.equal(report.presentationUnknownCount, 0,
    `live camera geometry must be measurable: ${JSON.stringify(report.presentationUnknownReasons)}`);
  assert.equal(report.loaderDiagnostics.available, true,
    `authored asset runtime diagnostics should be available: ${JSON.stringify(report.loaderDiagnostics)}`);
  assert.equal(report.loaderDiagnostics.release, true, 'live asset probe should exercise default release mode');
  assert.equal(report.loaderDiagnostics.partRoot, RELEASE_PART_ROOT,
    'default live authored parts should load from the generated release asset root');
  assert.equal(report.loaderDiagnostics.loadedCount, report.loaderDiagnostics.declaredCount,
    `all declared authored GLB parts should load successfully: ${JSON.stringify(report.loaderDiagnostics.failures || [])}`);
  assert.equal(report.loaderDiagnostics.wholeShipFailureCount, 0,
    `all live-declared whole-ship GLBs should load as authored hull/body assets: ${JSON.stringify(report.loaderDiagnostics.failures || [])}`);
  assert.deepEqual(report.nonReleasePartUrls, [],
    `visible authored ships should reference release GLBs only: ${JSON.stringify(report.nonReleasePartUrls)}`);
  assert.ok(report.instancePoolCount + report.staticBatchCount > 0,
    'authored opaque GLB primitives should be wired into scene static batches or instance pools');
  assert.ok(report.instancePoolLiveCount + report.staticBatchCount > 0,
    'scene should contain live authored GLB static batches or pooled instances');
  const packagePoolApplicability = assessAuthoredPackagePoolApplicability(report);
  assert.equal(packagePoolApplicability.pass, true,
    `package pooling eligibility must be measured: ${JSON.stringify(packagePoolApplicability)}`);
  const repeatedPackagePoolProof = packagePoolApplicability.status === 'required'
    ? assessRepeatedAuthoredPackagePoolProof(report, { compatibleCandidates: packagePoolApplicability.compatibleCandidates })
    : { pass: null, status: 'not-applicable', reason: packagePoolApplicability.reason,
      representation: 'authored body proof required; retained rigid sharing not assessed' };
  if (packagePoolApplicability.status === 'required') {
    assert.ok(report.repeatedPackageShipPoolKeys.length > 0,
      `eligible repeated package surfaces must share a real pool: ${JSON.stringify(report.packageShipPoolRoots)}`);
    assert.equal(repeatedPackagePoolProof.pass, true,
      `two frequent authored roots must own distinct live slots in one exact package pool chunk: ${JSON.stringify(repeatedPackagePoolProof, null, 2)}`);
  }
  assert.deepEqual(report.ships.filter((ship) => (
    ship.packageInstancePoolKeys.length > 0 && !ship.packagePoolTextureResidency.allResident
  )).map(summarizeShip), [],
  'package pool proxies must retain the exact materials whose textures completed GPU residency');
  assert.equal(report.loaderDiagnostics.failureCount, 0,
    `all declared authored GLB parts should pass the live runtime loader: ${JSON.stringify(report.loaderDiagnostics.failures || [])}`);
  assertAuthoredAdmissionSlotBound(report.authoredUpgradeDiagnostics);
  assert.ok(report.authoredUpgradeDiagnostics && report.authoredUpgradeDiagnostics.maxConcurrentDecode <= 1,
    `authored asset decode admission must remain serial: ${JSON.stringify(report.authoredUpgradeDiagnostics)}`);
  assert.ok(report.authoredUpgradeDiagnostics && report.authoredUpgradeDiagnostics.peakActivePlannedBytes < 3 * 1024 * 1024 * 1024,
    `authored admission memory proxy must remain below 3 GiB: ${JSON.stringify(report.authoredUpgradeDiagnostics)}`);
  assert.deepEqual(pageIssues.errorIssues(), [], 'browser page should not report runtime errors during the asset probe');

  output = {
    candidate,
    route: probeRoute,
    inputSource: 'fixture',
    injectedState: true,
    fixture: {
      seed: 47,
      internalEvents: ['game:new', 'ui:closeAll'],
    },
    viewport: { width: WIDTH, height: HEIGHT },
    browser: browserIdentity,
    gpu: browserIdentity.webgl,
    mode: report.mode,
    tick: report.tick,
    shipCount: report.shipCount,
    presentedShipCount: report.presentedShipCount,
    authoredShipCount: report.authoredShipCount,
    instancePoolCount: report.instancePoolCount,
    instancePoolLiveCount: report.instancePoolLiveCount,
    packageShipPoolRoots: report.packageShipPoolRoots,
    packagePoolApplicability,
    repeatedPackageShipPoolKeys: report.repeatedPackageShipPoolKeys,
    repeatedPackagePoolProof,
    staticBatchCount: report.staticBatchCount,
    loaderDiagnostics: {
      available: report.loaderDiagnostics.available,
      release: report.loaderDiagnostics.release,
      partRoot: report.loaderDiagnostics.partRoot,
      declaredCount: report.loaderDiagnostics.declaredCount,
      loadedCount: report.loaderDiagnostics.loadedCount,
      failureCount: report.loaderDiagnostics.failureCount,
      wholeShipDeclaredCount: report.loaderDiagnostics.wholeShipDeclaredCount,
      wholeShipLoadedCount: report.loaderDiagnostics.wholeShipLoadedCount,
      wholeShipFailureCount: report.loaderDiagnostics.wholeShipFailureCount,
    },
    player: summarizeShip(player),
    authoredShips: report.authoredShips.map(summarizeShip),
    authoredDeadline: report.authoredDeadline,
    authoredUpgradeDiagnostics: report.authoredUpgradeDiagnostics,
    startupTrace,
    shipCoverageView,
    defaultViewScreenshot: artifactFileEvidence(DEFAULT_SHOT),
    screenshotView: 'expanded-public-wheel-ship-coverage',
    screenshot: artifactFileEvidence(SHOT),
  };
} catch (error) {
  runError = error;
  error.authoredShipCoverageView ||= shipCoverageView;
  if (error.authoredShipCoverageView) console.error(`[authored-assets] retained coverage view ${JSON.stringify(error.authoredShipCoverageView)}`);
  failureStage = cdp?.stage || stage;
  if (error?.authoredShipDiagnostics) {
    console.error(`[authored-assets] retained ship diagnostics ${JSON.stringify(error.authoredShipDiagnostics)}`);
  }
} finally {
  enterStage('owned runtime cleanup', 1000);
  if (cdp) await evalVoid(cdp, `(() => {
    window.__SF_STARTUP_FAILURE_OBSERVER__?.dispose();
    delete window.__SF_STARTUP_FAILURE_OBSERVER__;
  })()`).catch(() => {});
  cdp?.dispose();
  cleanupProof = await closeOwnedAuthoredProbeRuntime({
    ws,
    chrome,
    server,
    debugPort,
    profileDir,
  });
}

let cleanupError = null;
try { assertAuthoredProbeCleanup(cleanupProof); }
catch (error) { cleanupError = error; }
let candidateError = null;
try {
  const currentCandidate = collectAuthoredProbeCandidateIdentity();
  assert.equal(currentCandidate.sourceDigest, candidate.sourceDigest,
    'authored probe source files changed during execution');
  assert.deepEqual(currentCandidate.worktreeStatus, candidate.worktreeStatus,
    'authored probe candidate worktree changed during execution');
  if (currentCandidate.head !== candidate.head) {
    const diff = gitText(['diff', '--name-only', candidate.head, currentCandidate.head]);
    const changedProbeFiles = (diff ? diff.split(/\r?\n/).filter(Boolean) : []).filter(isProbeRelevantPath);
    assert.deepEqual(changedProbeFiles, [],
      `authored probe candidate relevant files changed mid-run: ${JSON.stringify(changedProbeFiles)}`);
  }
} catch (error) {
  candidateError = error;
}
if (runError || cleanupError || candidateError) {
  const errors = [runError, cleanupError, candidateError].filter(Boolean);
  const failure = {
    status: 'FAIL',
    stage: failureStage,
    candidate,
    route: output && output.route || null,
    cleanup: cleanupProof,
    errors: errors.map((error) => ({
      name: error && error.name || 'Error',
      message: error && error.message || String(error),
      ...(error?.authoredShipDiagnostics ? { authoredShipDiagnostics: error.authoredShipDiagnostics } : {}),
      ...(error?.authoredShipCoverageView ? { authoredShipCoverageView: error.authoredShipCoverageView } : {}),
    })),
  };
  const renderedFailure = JSON.stringify(failure, null, 2);
  if (REPORT) writeJsonReport(REPORT, failure);
  if (LOG) writeTextReport(LOG, `Authored GLB live probe FAIL\n${renderedFailure}\n`);
  if (errors.length === 1) throw errors[0];
  throw new AggregateError(errors, 'Authored GLB live probe and owned-runtime cleanup failed');
}

const finalOutput = finalizeAuthoredProbeEvidence(output, cleanupProof);
const renderedOutput = JSON.stringify(finalOutput, null, 2);
if (REPORT) writeJsonReport(REPORT, finalOutput);
if (LOG) writeTextReport(LOG, `Authored GLB live probe PASS\n${renderedOutput}\n`);
console.log('Authored GLB live probe PASS');
console.log(renderedOutput);
return finalOutput;
}

if (isMainModule()) await runAuthoredAssetsLiveProbe();

export function assessRepeatedAuthoredPackagePoolProof(report, options = {}) {
  const matrixEpsilon = Number.isFinite(options.matrixEpsilon)
    ? Math.max(0, options.matrixEpsilon)
    : 0.00001;
  const pools = new Map();
  const failures = [];
  for (const pool of Array.isArray(report && report.instancePools) ? report.instancePools : []) {
    const identity = exactPoolIdentity(pool && pool.key, pool && pool.chunk);
    const slots = new Map();
    for (const slot of Array.isArray(pool && pool.submittedSlotMatrices) ? pool.submittedSlotMatrices : []) {
      if (Number.isInteger(slot && slot.index)) slots.set(slot.index, slot);
    }
    pools.set(identity, { ...pool, identity, slots });
  }

  const groups = new Map();
  for (const ship of Array.isArray(report && report.ships) ? report.ships : []) {
    if (!ship || ship.presented !== true || ship.state !== 'authored' || !isFrequentAuthoredRoot(ship)) continue;
    for (const submission of Array.isArray(ship.packagePoolSubmissions) ? ship.packagePoolSubmissions : []) {
      const identity = exactPoolIdentity(submission && submission.key, submission && submission.chunk);
      const expectedToken = poolSlotTokenForEvidence(
        submission && submission.key,
        submission && submission.chunk,
        submission && submission.index,
      );
      const pool = pools.get(identity);
      const slot = pool && pool.slots.get(submission && submission.index);
      const reasons = [];
      if (!pool) reasons.push('missing-exact-pool-chunk');
      if (pool && pool.visible !== true) reasons.push('pool-hidden');
      if (pool && pool.sceneParented !== true) reasons.push('pool-not-scene-parented');
      if (!slot) reasons.push('slot-not-submitted');
      if (slot && !(Math.abs(Number(slot.determinant) || 0) > 1e-12)) reasons.push('slot-matrix-zero');
      if (submission && submission.submitted !== true) reasons.push('submission-not-live');
      if (!submission || submission.token !== expectedToken) reasons.push('slot-token-mismatch');
      if (!submission || submission.proxyIsInstanceProxy !== true) reasons.push('not-instance-proxy');
      if (!submission || submission.proxyIsRenderPackagePooled !== true) reasons.push('not-package-pooled');
      if (!submission || submission.proxyIsMesh !== false) reasons.push('direct-mesh-not-suppressed');
      if (!submission || submission.directDrawSuppressed !== true) reasons.push('visible-direct-draw-present');
      if (!submission || submission.visibleThroughRoot !== true) reasons.push('proxy-not-presented');
      if (slot && !matricesApproximatelyEqual(slot.matrix, submission && submission.proxyMatrix, matrixEpsilon)) {
        reasons.push('proxy-slot-matrix-mismatch');
      }
      if (reasons.length) {
        failures.push({ rootId: ship.id, identity, token: submission && submission.token || null, reasons });
        continue;
      }
      let group = groups.get(identity);
      if (!group) {
        group = { identity, key: submission.key, chunk: Number(submission.chunk) || 0, roots: new Map(), tokens: new Set() };
        groups.set(identity, group);
      }
      group.tokens.add(submission.token);
      let root = group.roots.get(ship.id);
      if (!root) {
        root = {
          id: ship.id,
          defId: ship.defId || null,
          trafficRole: ship.trafficRole || null,
          tokens: new Set(),
        };
        group.roots.set(ship.id, root);
      }
      root.tokens.add(submission.token);
    }
  }

  const proofs = [];
  for (const group of groups.values()) {
    if (group.roots.size < 2 || group.tokens.size < 2) continue;
    if (options.compatibleCandidates && !options.compatibleCandidates.some(candidate => (
      candidate.poolKey === group.key
        && candidate.rootIds.filter(id => group.roots.has(id)).length >= 2
    ))) continue;
    proofs.push({
      key: group.key,
      chunk: group.chunk,
      distinctRootCount: group.roots.size,
      distinctSlotCount: group.tokens.size,
      slotTokens: [...group.tokens].sort(),
      roots: [...group.roots.values()].map((root) => ({
        id: root.id,
        defId: root.defId,
        trafficRole: root.trafficRole,
        slotTokens: [...root.tokens].sort(),
      })),
    });
  }
  proofs.sort((a, b) => exactPoolIdentity(a.key, a.chunk).localeCompare(exactPoolIdentity(b.key, b.chunk)));
  if (!proofs.length) failures.push({ reason: 'no-two-root-two-slot-exact-package-pool-proof' });
  return { pass: proofs.length > 0, matrixEpsilon, proofs, failures };
}

export function assertAuthoredAdmissionSlotBound(diagnostics) {
  assert.ok(diagnostics && Number.isSafeInteger(diagnostics.maxConcurrentAdmissionSlots)
    && diagnostics.maxConcurrentAdmissionSlots >= 0 && diagnostics.maxConcurrentAdmissionSlots <= 4
    && Number.isSafeInteger(diagnostics.activeAdmissionSlots) && diagnostics.activeAdmissionSlots >= 0
    && diagnostics.activeAdmissionSlots <= diagnostics.maxConcurrentAdmissionSlots,
  `authored decode/compose admission slots must stay bounded: ${JSON.stringify(diagnostics)}`);
}

// Serialized into the page so every snapshot reads the same live camera contract. An
// unreadable bound/range is owed evidence, never a reason to call a core body off camera.
export function createAuthoredPresentationReader(THREE, camera, scene) {
  const unknown = new Map();
  const worldSphere = THREE ? new THREE.Sphere() : null;
  let frustum = null;
  try {
    if (!camera.projectionMatrix.elements.every(Number.isFinite)
        || !camera.matrixWorldInverse.elements.every(Number.isFinite)) throw new Error('unreadable camera');
    const projection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum = new THREE.Frustum().setFromProjectionMatrix(projection, camera.coordinateSystem, camera.reversedDepth);
  } catch (_) { /* unknown camera stays conservative below */ }
  const noteUnknown = (object, reason) => {
    const key = String(object?.uuid || object?.name || 'unknown');
    if (!unknown.has(key)) unknown.set(key, { name: String(object?.name || '').slice(0, 160), reason });
    return true;
  };
  function isPresented(object, root) {
    const proxy = object?.userData?.spacefaceRenderPackagePooled === true
      && object?.userData?.spacefaceInstanceProxy === true;
    if (!object || !(object.isMesh || object.isLine || object.isPoints || object.isSprite || proxy)) return false;
    let reachedRoot = false, reachedScene = false;
    for (let node = object; node; node = node.parent) {
      if (node.visible === false) return false;
      if (node === root) reachedRoot = true;
      if (node === scene) { reachedScene = true; break; }
    }
    if (!reachedRoot || !reachedScene) return false;
    if (camera?.layers && object.layers && !camera.layers.test(object.layers)) return false;
    if (object.isInstancedMesh && object.count === 0) return false;
    if (object.geometry?.isInstancedBufferGeometry && object.geometry.instanceCount === 0) return false;
    if (!frustum) return noteUnknown(object, 'unreadable-live-camera');
    try {
      if (object.isSprite) {
        if (!frustum.intersectsSprite(object)) return false;
      } else {
        const geometry = object.geometry;
        if (!geometry) return noteUnknown(object, 'missing-draw-geometry');
        // Instanced/SkinnedMesh own aggregate bounds. Falling back to one primitive's
        // geometry sphere would misclassify displaced instances; missing caches are UNKNOWN.
        const sphere = object.boundingSphere !== undefined ? object.boundingSphere : geometry.boundingSphere;
        if (!sphere || !Number.isFinite(sphere.radius) || sphere.radius < 0
            || ![sphere.center.x, sphere.center.y, sphere.center.z].every(Number.isFinite)
            || !object.matrixWorld?.elements?.every(Number.isFinite)) {
          return noteUnknown(object, 'unreadable-draw-bound');
        }
        worldSphere.copy(sphere).applyMatrix4(object.matrixWorld);
        if (!frustum.intersectsSphere(worldSphere)) return false;
      }
    } catch (_) { return noteUnknown(object, 'unreadable-draw-bound'); }
    const geometry = object.geometry;
    if (object.isSprite) return object.material?.visible !== false;
    if (object.isInstancedMesh && (!Number.isInteger(object.count) || object.count < 0)
        || geometry.isInstancedBufferGeometry && !(geometry.instanceCount === Infinity
          || Number.isInteger(geometry.instanceCount) && geometry.instanceCount >= 0)) {
      return noteUnknown(object, 'unreadable-instance-count');
    }
    const count = geometry.index?.count ?? geometry.attributes?.position?.count;
    const start = geometry.drawRange?.start ?? 0;
    const range = geometry.drawRange?.count ?? Infinity;
    if (!Number.isFinite(count) || count < 0 || !Number.isFinite(start) || start < 0
        || !(range === Infinity || Number.isFinite(range) && range >= 0)) {
      return noteUnknown(object, 'unreadable-draw-range');
    }
    const end = Math.min(count, start + range);
    const minimum = object.isMesh || proxy ? 3 : object.isLine ? 2 : 1;
    if (end - start < minimum) return false;
    if (!object.material) return noteUnknown(object, 'missing-draw-material');
    if (!Array.isArray(object.material)) return object.material.visible !== false;
    if (!Array.isArray(geometry.groups)) return noteUnknown(object, 'unreadable-material-groups');
    let visible = false;
    for (const group of geometry.groups) {
      if (!Number.isFinite(group.start) || !Number.isFinite(group.count)) {
        visible = noteUnknown(object, 'unreadable-material-group');
        continue;
      }
      if (Math.min(end, group.start + group.count) - Math.max(start, group.start) >= minimum
          && object.material[group.materialIndex] && object.material[group.materialIndex].visible !== false) visible = true;
    }
    return visible;
  }
  return {
    isPresented,
    hasPresentedSurface(root) {
      let presented = false;
      root?.traverse(object => { if (isPresented(object, root)) presented = true; });
      return presented;
    },
    unknownReasons: () => [...unknown.values()].slice(0, 12),
    unknownCount: () => unknown.size,
  };
}

// Read the actual package source plan, before per-instance material/drive specialization.
// Known motion excludes generic pooling; a missing plan is UNKNOWN, not an exemption.
export function inspectLegacyPackagePoolEligibility(root, isRigidOpaqueBatchableSurface, objectPrototype, contracts = {}) {
  const result = { packageCount: 0, primitiveCount: 0, eligiblePrimitiveCount: 0,
    unknownPrimitiveCount: 0, exclusions: {}, candidates: [] };
  const exclude = reason => { result.exclusions[reason] = (result.exclusions[reason] || 0) + 1; };
  root?.traverse(object => {
    const instance = object.userData?.renderPackageInstance;
    if (!instance) return;
    result.packageCount++;
    if (!Array.isArray(instance.planEntries) || instance.planEntries.length === 0) {
      if (instance.root?.userData?.spacefaceFlightStaticV3 === true) exclude('flight-static-direct-route');
      else { result.unknownPrimitiveCount++; exclude('unreadable-source-plan'); }
      return;
    }
    for (let index = 0; index < instance.planEntries.length; index++) {
      const entry = instance.planEntries[index];
      const source = entry?.source;
      if (!source?.isObject3D) { result.unknownPrimitiveCount++; exclude('unreadable-source-node'); continue; }
      if (!source?.isMesh) continue;
      result.primitiveCount++;
      const tags = source.userData?.spacefaceTags || {};
      if (!source.geometry || !source.material) {
        result.unknownPrimitiveCount++; exclude('unreadable-source-primitive'); continue;
      }
      let moving = false;
      for (let node = source; node; node = node.parent) {
        const t = node.userData?.spacefaceTags || {};
        if (t.motionGroup || t.animated || t.drive || t.fan || t.turret
            || node.userData?.animated || node.userData?.isTurret) moving = true;
      }
      if (moving) { exclude('authored-motion'); continue; }
      if (source.onBeforeRender !== objectPrototype.onBeforeRender
          || source.onAfterRender !== objectPrototype.onAfterRender) {
        exclude('per-object-render-hook'); continue;
      }
      if (tags.instance === false || source.material.depthWrite === false) {
        exclude('dedicated-per-owner-surface'); continue;
      }
      if (!isRigidOpaqueBatchableSurface(source, tags)) { exclude('non-rigid-or-non-opaque-surface'); continue; }
      result.eligiblePrimitiveCount++;
      const live = instance.planNodes?.[index];
      const poolKey = live?.userData?.spacefaceInstancePoolKey;
      let programKey = null, expectedPoolKey = null;
      try {
        programKey = contracts.rigidOpaqueMaterialProgramKey?.(live?.material);
        expectedPoolKey = contracts.instancePoolIdentity?.(live?.geometry, live?.material);
      } catch (_) { /* unreadable canonical identity is UNKNOWN below */ }
      if (!live?.geometry?.uuid || !live?.material?.uuid || live.geometry !== source.geometry
          || typeof poolKey !== 'string' || !poolKey || poolKey !== expectedPoolKey
          || typeof programKey !== 'string' || !programKey || !live.layers
          || !Number.isFinite(live.renderOrder)) {
        result.unknownPrimitiveCount++; exclude('unreadable-compatible-candidate-key'); continue;
      }
      const key = JSON.stringify([poolKey, live.geometry.uuid, live.material.uuid, programKey,
        live.layers.mask, live.renderOrder, live.castShadow === true, live.receiveShadow === true]);
      if (!result.candidates.some(candidate => candidate.key === key)) result.candidates.push({ key, poolKey });
    }
  });
  if (!result.packageCount) exclude('no-render-package-source-plan');
  return result;
}

export function assessAuthoredPackagePoolApplicability(report) {
  const roots = (report?.ships || []).filter(ship => ship.presented === true
    && ship.state === 'authored' && isFrequentAuthoredRoot(ship));
  const unknown = roots.filter(ship => !ship.legacyPackagePoolEligibility
    || ship.legacyPackagePoolEligibility.unknownPrimitiveCount > 0
    || ship.legacyPackagePoolEligibility.eligiblePrimitiveCount > 0
      && !ship.legacyPackagePoolEligibility.candidates?.length);
  const eligible = roots.filter(ship => ship.legacyPackagePoolEligibility?.eligiblePrimitiveCount > 0);
  const byCandidate = new Map();
  for (const ship of eligible) {
    for (const candidate of ship.legacyPackagePoolEligibility.candidates || []) {
      if (!candidate?.key || !candidate.poolKey) {
        if (!unknown.includes(ship)) unknown.push(ship);
        continue;
      }
      let group = byCandidate.get(candidate.key);
      if (!group) byCandidate.set(candidate.key, group = { key: candidate.key, poolKey: candidate.poolKey, rootIds: new Set() });
      group.rootIds.add(ship.id);
    }
  }
  const compatibleCandidates = [...byCandidate.values()].filter(candidate => candidate.rootIds.size >= 2)
    .map(candidate => ({ ...candidate, rootIds: [...candidate.rootIds] }));
  const applicable = compatibleCandidates.length > 0;
  return {
    status: unknown.length ? 'unknown' : applicable ? 'required' : 'not-applicable',
    pass: unknown.length === 0,
    presentedFrequentRootCount: roots.length,
    eligibleRootCount: eligible.length,
    compatibleCandidates,
    unknownRootIds: unknown.map(ship => ship.id),
    reason: unknown.length ? 'unreadable-package-source-eligibility'
      : applicable ? 'two-compatible-authored-roots' : 'no-compatible-repeated-package-primitives',
    roots: roots.map(ship => ({ id: ship.id, defId: ship.defId,
      ...ship.legacyPackagePoolEligibility })),
  };
}

// WHAT CAN ACTUALLY CHANGE THIS PROBE'S ANSWER.
//
// This gate used to demand a globally clean worktree. On a shared checkout that is not a real
// constraint -- several lanes write this tree continuously, so "clean" is a state that never
// arrives, and waiting for it turned a working probe into an unrunnable one. It was also broader
// than its own purpose: a dirty stylesheet, an audio recipe or a design document cannot change
// whether a station's GLB finishes admitting.
//
// The purpose worth keeping is attributability -- evidence must name the tree that produced it.
// That survives, made precise instead of broad. The run fails if anything that can change the
// answer is dirty: the probe's own declared source files, the runtime that places and admits
// entities, and the assets themselves. Everything else is recorded in the report so a reader can
// see exactly what state produced the capture. The source digest independently catches any mid-run
// edit to the declared files.

function isProbeRelevantPath(file) {
  // git --porcelain always reports forward slashes, so no separator fixing is needed.
  const path = String(file || '');
  // Prose is never a runtime input. Instruction files live inside these very trees --
  // assets/AGENTS.md, src/render/AGENTS.md and their siblings are edited constantly by other
  // lanes -- and no Markdown has ever decided whether a GLB finishes admitting. Excluding
  // documentation keeps the gate about the thing it measures rather than about who happened
  // to be writing notes when it ran.
  if (/\.(?:md|markdown|txt)$/i.test(path)) return false;
  if (path.startsWith('src/render/') && (path.endsWith('Vfx.js') || path.includes('/vfx/'))) return false;
  if (path.startsWith('src/core/fields/')) return false;
  if (path.startsWith('src/core/sg02') || path.startsWith('src/core/flight/')) return false;
  if (AUTHORED_PROBE_SOURCE_FILES.includes(path)) return true;
  if (PROBE_RELEVANT_EXTRA_FILES.includes(path)) return true;
  return PROBE_RELEVANT_PREFIXES.some((prefix) => path.startsWith(prefix));
}

/** `git status --porcelain` lines are "XY path"; a rename carries "old -> new", and both sides count. */
function statusLineTouchesProbe(line) {
  const body = String(line || '').slice(3).trim().replace(/^"(.*)"$/, '$1');
  return body.split(' -> ').some((part) => isProbeRelevantPath(part.trim()));
}

/** Dirty paths that cannot change this probe's answer. Reported for provenance, never fatal. */
export function collectUnrelatedWorktreeNoise() {
  const status = gitText(['status', '--porcelain=v1', '--untracked-files=all']);
  // Split on LF and trim, which drops a CR without needing an escaped literal here.
  const lines = status ? status.split(String.fromCharCode(10)).map((l) => l.trim()).filter(Boolean) : [];
  return lines.filter((line) => !statusLineTouchesProbe(line));
}

export function collectAuthoredProbeCandidateIdentity() {
  const status = gitText(['status', '--porcelain=v1', '--untracked-files=all']);
  const worktreeStatus = status ? status.split(/\r?\n/).filter(Boolean).filter(statusLineTouchesProbe) : [];
  const worktreeFiles = [...new Set(worktreeStatus.flatMap(statusLinePaths))];
  const sourceFiles = [...new Set([...AUTHORED_PROBE_SOURCE_FILES, ...worktreeFiles])].sort();
  const sourceDigest = createHash('sha256');
  for (const file of sourceFiles) {
    sourceDigest.update(file);
    sourceDigest.update('\0');
    try {
      sourceDigest.update(readFileSync(join(ROOT, file)));
    } catch (error) {
      if (error && error.code !== 'ENOENT') throw error;
      sourceDigest.update('[missing from working tree]');
    }
    sourceDigest.update('\0');
  }
  return {
    head: gitText(['rev-parse', 'HEAD']),
    originMaster: gitText(['rev-parse', 'origin/master']),
    branch: gitText(['branch', '--show-current']),
    sourceDigest: sourceDigest.digest('hex'),
    sourceFiles,
    // Only paths that can change the answer. The content digest also includes each relevant dirty
    // path, while unrelated lane edits remain outside this candidate's identity.
    worktreeStatus,
  };
}

function statusLinePaths(line) {
  const body = String(line || '').slice(3).trim().replace(/^"(.*)"$/, '$1');
  return body.split(' -> ').map((part) => part.trim()).filter(isProbeRelevantPath);
}

export function assertAuthoredProbeCleanup(cleanup) {
  const failures = [];
  for (const name of ['chrome', 'server']) {
    const processProof = cleanup && cleanup[name];
    if (!processProof || processProof.started !== true) {
      failures.push(`${name === 'chrome' ? 'Chrome' : 'game server'} process proof is missing`);
    } else if (processProof.exitConfirmed !== true) {
      failures.push(`${name} process ${processProof.pid || 'unknown'} did not exit`);
    }
  }
  const ports = Array.isArray(cleanup && cleanup.ports) ? cleanup.ports : [];
  for (const name of ['chrome-debug', 'game-server']) {
    if (!ports.some((port) => port && port.name === name && Number.isInteger(port.port))) {
      failures.push(`${name} port proof is missing`);
    }
  }
  for (const port of ports) {
    if (Number.isInteger(port && port.port) && port.refused !== true) {
      failures.push(`${port.name || 'owned'} port ${port.port} still accepts connections`);
    }
  }
  if (!cleanup || !cleanup.profile || !cleanup.profile.path) {
    failures.push('owned Chrome profile proof is missing');
  } else if (cleanup.profile.deleted !== true) {
    failures.push(`owned Chrome profile was not deleted: ${cleanup.profile.path}`);
  }
  for (const failure of Array.isArray(cleanup && cleanup.failures) ? cleanup.failures : []) {
    failures.push(String(failure));
  }
  assert.deepEqual(failures, [], `authored probe cleanup incomplete: ${failures.join('; ')}`);
  return cleanup;
}

export function finalizeAuthoredProbeEvidence(output, cleanup) {
  assert.ok(output && typeof output === 'object', 'authored probe output is required before PASS');
  assertAuthoredProbeCleanup(cleanup);
  return { status: 'PASS', ...output, cleanup };
}

function exactPoolIdentity(key, chunk) {
  return `${String(key || '')}|${Number(chunk) || 0}`;
}

function poolSlotTokenForEvidence(key, chunk, index) {
  return `${exactPoolIdentity(key, chunk)}|${Number(index)}`;
}

function matricesApproximatelyEqual(first, second, epsilon) {
  if (!Array.isArray(first) || !Array.isArray(second) || first.length !== 16 || second.length !== 16) return false;
  for (let index = 0; index < 16; index++) {
    if (!Number.isFinite(first[index]) || !Number.isFinite(second[index])) return false;
    if (Math.abs(first[index] - second[index]) > epsilon) return false;
  }
  return true;
}

function isFrequentAuthoredRoot(root) {
  const defId = String(root && root.defId || '').toLowerCase();
  const trafficRole = String(root && root.trafficRole || '').toLowerCase();
  const urls = Array.isArray(root && root.wholeShipBodyUrls) ? root.wholeShipBodyUrls : [];
  return defId === 'ship_wasp'
    || defId === 'ship_mule'
    || defId === 'ship_atlas'
    || trafficRole === 'hauler'
    || trafficRole === 'freighter'
    || urls.some((url) => /(?:wasp|helios_span)/i.test(String(url || '')));
}

function gitText(args) {
  const result = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${String(result.stderr || result.stdout || '').trim()}`);
  }
  return String(result.stdout || '').trim();
}

function artifactFileEvidence(file) {
  const absolute = resolve(file);
  const bytes = readFileSync(absolute);
  return {
    path: file,
    bytes: statSync(absolute).size,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

function isMainModule() {
  return !!process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
}

// The body/pool proof owes three presented ships, not three arbitrary loaded sector records.
// Seed 47 does not guarantee that coverage in its default camera. Preserve the default safety
// observation first, then use five ordinary public wheel notches for a separately labeled view.
// This remains a fixture probe: New Game events and the later Helios pose leg are disclosed.
export async function establishAuthoredShipCoverageView(cdp, options = {}) {
  const now = options.now || (() => performance.now());
  const pause = options.sleep || sleep;
  const deadlineMs = options.deadlineMs ?? now() + AUTHORED_SHIP_TIMEOUT_MS;
  const evidence = { firstDefaultView: null, defaultView: null, requestedCoverageView: null,
    cameraConvergenceUnmeasured: true,
    coverage: 'expanded-public-wheel-ship-coverage', defaultViewIsThreeShipAcceptance: false,
    expectedRequestedZoom: null, acknowledgedWheelInputs: 0,
    timingsMs: {},
    input: { type: 'mouseWheel', notches: 5, deltaY: 120, x: WIDTH / 2, y: HEIGHT / 2 },
  };
  let step = 'defaultReady', stepStart = now();
  function advance(next) {
    const end = now();
    evidence.timingsMs[step] = Math.round(end - stepStart);
    step = next;
    stepStart = end;
  }
  try {
    while (true) {
      assert.ok(now() < deadlineMs, 'default startup readiness exhausted the original admission deadline');
      evidence.defaultView = options.observeDefaultView
        ? await options.observeDefaultView() : await collectAuthoredGateSnapshot(cdp);
      evidence.firstDefaultView ||= evidence.defaultView;
      const initial = evidence.defaultView;
      assert.equal(initial.presentationUnknownCount, 0, 'default startup presentation must be measurable');
      assert.equal(initial.authoredShipCount, initial.presentedShipCount,
        'default startup must not present unauthored ships before coverage input');
      assert.equal(initial.view.requestedZoom, 144,
        'coverage route requires the declared untouched default requested zoom');
      assert.ok(now() < deadlineMs, 'default startup readiness exhausted the original admission deadline');
      if (initial.playerState === 'authored') break;
      // A hidden pending player is not an exposed placeholder. Let the ordinary frame loop
      // finish readiness without requesting assets, changing the camera, or extending the budget.
      await pause(Math.min(50, deadlineMs - now()));
    }
    // The flight wheel steps by a ratio, so the five notches compound from the observed view.
    evidence.expectedRequestedZoom = evidence.defaultView.view.requestedZoom * 1.15 ** evidence.input.notches;
    const capture = options.captureDefaultView || (() => captureScreenshot(cdp, DEFAULT_SHOT));
    advance('defaultScreenshot');
    await capture();
    if (options.prepareExpandedView) {
      advance('prepareReader');
      await options.prepareExpandedView(evidence.expectedRequestedZoom);
    }
    for (let i = 0; i < evidence.input.notches; i++) {
      assert.ok(now() < deadlineMs, 'coverage setup exhausted the original admission deadline');
      advance(`wheel${i + 1}`);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel',
        x: evidence.input.x, y: evidence.input.y, deltaX: 0, deltaY: evidence.input.deltaY });
      evidence.acknowledgedWheelInputs++;
    }
    advance('firstExpandedRead');
    evidence.requestedCoverageView = options.observeExpandedView
      ? await options.observeExpandedView(evidence.expectedRequestedZoom)
      : await collectAuthoredGateSnapshot(cdp);
    advance(null);
    const actualZoom = evidence.requestedCoverageView.view.requestedZoom;
    assert.ok(Math.abs(actualZoom - evidence.expectedRequestedZoom) < 1e-6,
      `public wheel input must actually establish the declared coverage zoom (expected ${evidence.expectedRequestedZoom}, got ${actualZoom})`);
    return evidence;
  } catch (error) {
    if (step) {
      evidence.failedStep = step;
      advance(null);
    }
    error.authoredShipCoverageView = evidence;
    throw error;
  }
}

// Also serialized into the page. The untouched camera is never a coverage sample.
function shipGateReady(snapshot, minimum, zoom) {
  return !!snapshot && snapshot.playerState === 'authored'
    && snapshot.presentedShipCount >= minimum
    && snapshot.authoredShipCount === snapshot.presentedShipCount
    && snapshot.presentationUnknownCount === 0
    && (zoom == null || (snapshot.mode === 'flight' && Number.isFinite(snapshot.view?.requestedZoom)
      && Math.abs(snapshot.view.requestedZoom - zoom) < 1e-6));
}

export async function waitForAuthoredShips(cdp, options = {}) {
  const now = typeof options.now === 'function' ? options.now : () => performance.now();
  const pause = typeof options.sleep === 'function' ? options.sleep : sleep;
  // D224: the admission and report budgets are injectable so the deadline-mechanics tests can pin
  // the exact sliver arithmetic at the pre-allowance figures while the probe defaults widen.
  const admissionTimeoutMs = Number.isFinite(options.admissionTimeoutMs)
    ? options.admissionTimeoutMs : AUTHORED_SHIP_TIMEOUT_MS;
  const reportTimeoutMs = Number.isFinite(options.reportTimeoutMs)
    ? options.reportTimeoutMs : AUTHORED_REPORT_TIMEOUT_MS;
  const startedAtMs = now();
  let deadline = null, report = null, firstGateReply = null, lastGateReply = null;
  let reportStartedAtMs = null, lastReportCompletedAtMs = null, retryStartedAtMs = null;
  let operation = 'admission', retryAttempts = 0;
  let readerId = options.preparedReaderId ?? null;
  try {
  cdp.setStage('authored ship admission', admissionTimeoutMs);
  let coverageElapsedMs = 0;
  let expandedZoom = null, firstObservation = null, coverage = null;
  if (typeof options.prepareCoverageView === 'function') {
    operation = 'coverage-view-setup';
    coverage = await options.prepareCoverageView({
      now, sleep: pause, deadlineMs: startedAtMs + admissionTimeoutMs,
      observeDefaultView: readerId ? async () => (await readPreparedShips(cdp, readerId)).snapshot : null,
      async prepareExpandedView(zoom) {
        expandedZoom = zoom;
        readerId ||= await prepareLiveShipReader(cdp);
      },
      async observeExpandedView(zoom) {
        assert.ok(readerId && zoom === expandedZoom, 'wheel observation needs its prepared reader');
        firstObservation = await readPreparedShips(cdp, readerId, zoom);
        return firstObservation.snapshot;
      },
    });
    coverageElapsedMs = now() - startedAtMs;
  }
  const remainingAdmissionMs = admissionTimeoutMs - (now() - startedAtMs);
  assert.ok(remainingAdmissionMs > 0, 'authored ship coverage setup exhausted the original admission deadline');
  if (typeof options.prepareCoverageView === 'function') {
    assert.ok(firstObservation && coverage?.acknowledgedWheelInputs === 5
      && coverage.requestedCoverageView === firstObservation.snapshot
      && expandedZoom === coverage.expectedRequestedZoom,
      'coverage needs the live observation after all five acknowledged wheel inputs');
  }
  deadline = await waitForAuthoredAssetDeadline({
    timeoutMs: remainingAdmissionMs,
    pollIntervalMs: 50,
    now, sleep: pause,
    onPoll: () => {
      if (firstObservation) return;
      operation = 'admission-render';
      return forceShipRender(cdp);
    },
    sample: async () => {
      operation = 'admission-snapshot';
      // The first post-wheel frame can be the only frame with three ships.
      // Consume it once, before advancing the scene or starting the catalog.
      const observation = firstObservation || (expandedZoom == null
        ? { snapshot: await collectAuthoredGateSnapshot(cdp) }
        : await readPreparedShips(cdp, readerId, expandedZoom));
      firstObservation = null;
      const { snapshot } = observation;
      report = observation.report || null;
      if (report) lastReportCompletedAtMs = now();
      lastGateReply = { completedAtMs: now(), snapshot };
      firstGateReply ||= lastGateReply;
      return snapshot;
    },
    isReady: snapshot => shipGateReady(snapshot, MIN_AUTHORED_SHIPS, expandedZoom)
      && (expandedZoom == null || (!!report && report.tick === snapshot.tick
        && report.requestedZoom === snapshot.view.requestedZoom)),
  });
  const diagnosticsStartedAtMs = reportStartedAtMs = now();
  console.log('[authored-assets] authored ship report');
  cdp.setStage('authored ship report', reportTimeoutMs);
  operation = 'report-collection';
  report = await collectAdmittedAuthoredReport(cdp, deadline.passed, { now, inPage: options.inPage, admittedReport: deadline.passed && report });
  lastReportCompletedAtMs ??= now();
  for (let attempt = 0; attempt < 50; attempt++) {
    if (!deadline.passed) break;
    const applicability = assessAuthoredPackagePoolApplicability(report);
    if (report.authoredShipCount >= MIN_AUTHORED_SHIPS
      && report.authoredShipCount === report.presentedShipCount
      && report.presentationUnknownCount === 0
      && applicability.pass
      && (applicability.status === 'not-applicable'
        || assessRepeatedAuthoredPackagePoolProof(report, { compatibleCandidates: applicability.compatibleCandidates }).pass)) break;
    retryAttempts++;
    retryStartedAtMs ??= now();
    operation = 'retry-wait';
    await pause(200);
    operation = 'retry-render';
    await forceShipRender(cdp);
    operation = 'retry-snapshot';
    const latest = await collectAuthoredReport(cdp);
    if (expandedZoom != null) assert.ok(Math.abs(latest.requestedZoom - expandedZoom) < 1e-6,
      'ship evidence retry left the expanded public wheel view');
    latest.loaderDiagnostics = report.loaderDiagnostics;
    report = latest;
    lastReportCompletedAtMs = now();
  }
  const diagnosticsCompletedAtMs = now();
  report.authoredDeadline = {
    passed: deadline.passed,
    timeoutMs: admissionTimeoutMs,
    elapsedMs: Math.round((deadline.passedAtMs ?? deadline.deadlineMs) - startedAtMs),
    coverageElapsedMs: Math.round(coverageElapsedMs),
    diagnosticsStartedAtMs,
    diagnosticsCompletedAtMs,
  };
  if (!deadline.passed) {
    throw new Error(`timeout waiting for authored GLB ships before playable flight; deadline=${JSON.stringify(report.authoredDeadline, null, 2)} diagnostics=${JSON.stringify({
      mode: report.mode,
      tick: report.tick,
      shipCount: report.shipCount,
      presentedShipCount: report.presentedShipCount,
      authoredShipCount: report.authoredShipCount,
      nonAuthoredShips: report.ships
        .filter((ship) => ship.presented && ship.state !== 'authored')
        .map(summarizeShip),
      pendingInvisibleAdmissions: report.ships
        .filter((ship) => !ship.presented)
        .map(summarizeShip),
      criticalStations: report.criticalStations,
      authoredUpgradeDiagnostics: report.authoredUpgradeDiagnostics,
    }, null, 2)}`);
  }
  return report;
  } catch (error) {
    // These are already-returned replies, never replacement evidence for a failed
    // deadline. A later CDP timeout must not erase the runtime state we did observe.
    error.authoredShipDiagnostics = {
      ...error.authoredShipDiagnostics,
      operation,
      elapsedMs: Math.round(now() - startedAtMs),
      reportElapsedMs: reportStartedAtMs === null ? null : Math.round(now() - reportStartedAtMs),
      retryElapsedMs: retryStartedAtMs === null ? null : Math.round(now() - retryStartedAtMs),
      retryAttempts,
      admission: deadline ? {
        passed: deadline.passed, timeoutMs: admissionTimeoutMs,
        elapsedMs: Math.round((deadline.passedAtMs ?? deadline.deadlineMs) - startedAtMs),
        lastOnTimeSnapshot: deadline.lastOnTimeSnapshot,
        postDeadlineSnapshot: deadline.postDeadlineSnapshot || null,
      } : null,
      queueMovement: firstGateReply === lastGateReply ? null
        : describeModelQueueMovement(firstGateReply.snapshot, lastGateReply.snapshot),
      lastGateReply,
      lastReportAgeMs: lastReportCompletedAtMs === null ? null : Math.round(now() - lastReportCompletedAtMs),
      lastReport: compactAuthoredShipReport(report),
      ...(report?.loaderDiagnostics ? { catalog: compactAuthoredCatalog(report.loaderDiagnostics) } : {}),
    };
    throw error;
  } finally {
    // A stalled page must not make cleanup extend the original deadline.
    if (readerId) void cdp.send('Runtime.releaseObject', { objectId: readerId }).catch(() => {});
  }
}

function compactAuthoredCatalog(loader) {
  if (!loader) return null;
  return {
    available: loader.available, declaredCount: loader.declaredCount, loadedCount: loader.loadedCount,
    failureCount: loader.failureCount, wholeShipDeclaredCount: loader.wholeShipDeclaredCount,
    wholeShipLoadedCount: loader.wholeShipLoadedCount, wholeShipFailureCount: loader.wholeShipFailureCount,
    progress: loader.progress || null, failures: loader.failures?.slice(0, 8) || [], error: loader.error,
  };
}

function compactAuthoredShipReport(report) {
  if (!report) return null;
  const scalarRow = value => Object.fromEntries(Object.entries(value || {})
    .filter(([, item]) => item == null || ['string', 'number', 'boolean'].includes(typeof item))
    .slice(0, 32).map(([key, item]) => [key, typeof item === 'string' ? item.slice(0, 400) : item]));
  const ship = value => value ? {
    ...scalarRow(value),
    packageInstancePoolKeys: value.packageInstancePoolKeys?.slice(0, 8) || [],
    packageSubmittedPoolKeys: value.packageSubmittedPoolKeys?.slice(0, 8) || [],
    legacyPackagePoolEligibility: value.legacyPackagePoolEligibility || null,
    authoredBodyProof: value.authoredBodyProof ? {
      ...scalarRow(value.authoredBodyProof), failures: value.authoredBodyProof.failures?.slice(0, 8) || [],
    } : null,
  } : null;
  const upgrade = report.authoredUpgradeDiagnostics;
  return {
    ...scalarRow(report), player: ship(report.player), ships: report.ships?.slice(0, 16).map(ship) || [],
    presentationUnknownReasons: report.presentationUnknownReasons || [],
    packagePoolApplicability: assessAuthoredPackagePoolApplicability(report),
    repeatedPackageShipPoolKeys: report.repeatedPackageShipPoolKeys?.slice(0, 12) || [],
    packageShipPoolRoots: report.packageShipPoolRoots?.slice(0, 12).map(pool => ({
      ...scalarRow(pool), roots: pool.roots?.slice(0, 8).map(scalarRow) || [],
    })) || [],
    instancePools: report.instancePools?.slice(0, 12).map(scalarRow) || [],
    criticalStations: report.criticalStations?.slice(0, 8).map(scalarRow) || [],
    authoredUpgradeDiagnostics: upgrade ? {
      ...scalarRow(upgrade), jobs: upgrade.jobs?.slice(-16).map(scalarRow) || [],
      partLoads: upgrade.partLoads?.slice(-8).map(scalarRow) || [],
    } : null,
  };
}

/**
 * Put the player a fixed standoff short of a named station, along the line already joining them.
 *
 * Writing `entity.pos` is the supported reposition under the `rapier-dynamic` authority --
 * `_maybeResyncBodyPose` re-seats the body from the entity whenever the two diverge -- but the
 * velocity has to be cleared too, or the resync carries the pre-jump momentum across and the ship
 * immediately drifts back out of reach. Returns what it did so a failure downstream can be read as
 * "the approach never happened" rather than "the asset never authored".
 */
function approachCriticalStation(cdp, stationId, standoffWu) {
  return evalJson(cdp, `(() => {
    const state = window.SF && window.SF.state || null;
    const player = state && state.entities ? state.entities.get(state.playerId) : null;
    const station = (state && Array.isArray(state.entityList) ? state.entityList : []).find((entity) => (
      entity && entity.type === 'station' && entity.alive !== false
      && entity.data && entity.data.stationId === ${JSON.stringify(stationId)}
    )) || null;
    if (!player || !player.pos) return { moved: false, reason: 'no player entity' };
    if (!station || !station.pos) return { moved: false, reason: 'station absent from the live entity list' };
    const from = { x: Number(player.pos.x), z: Number(player.pos.z) };
    const target = { x: Number(station.pos.x), z: Number(station.pos.z) };
    const dx = target.x - from.x;
    const dz = target.z - from.z;
    const range = Math.hypot(dx, dz);
    if (!Number.isFinite(range) || range === 0) return { moved: false, reason: 'degenerate approach vector' };
    const standoff = ${Number(standoffWu)};
    player.pos.x = target.x - (dx / range) * standoff;
    player.pos.z = target.z - (dz / range) * standoff;
    if (player.vel) { player.vel.x = 0; player.vel.z = 0; }
    return {
      moved: true,
      stationId: ${JSON.stringify(stationId)},
      standoffWu: standoff,
      fromWu: Math.round(range),
      from,
      to: { x: player.pos.x, z: player.pos.z },
      station: target,
    };
  })()`);
}

function collectCriticalStationSnapshot(cdp) {
  // The station-side twin of `collectAuthoredGateSnapshot`. It carries positions and the distance
  // to the player because the two ways this gate can fail look identical in `assetState` alone:
  // a package that is still streaming, and a station that is simply outside the seeded route's
  // streaming reach. Only the geometry tells them apart, so a timeout here reports both.
  return evalJson(cdp, `(async () => {
    const state = window.SF && window.SF.state || null;
    const THREE = state?.render?.scene && state.render.camera ? await import('three') : null;
    const presentation = (${createAuthoredPresentationReader.toString()})(THREE, state?.render?.camera, state?.render?.scene);
    const hasPresentedSurface = root => presentation.hasPresentedSurface(root);
    const player = state && state.entities ? state.entities.get(state.playerId) : null;
    const px = player && player.pos ? Number(player.pos.x) : null;
    const pz = player && player.pos ? Number(player.pos.z) : null;

    const stations = state && Array.isArray(state.entityList)
      ? state.entityList.filter((entity) => entity && entity.type === 'station' && entity.alive !== false)
        .map((entity) => {
          const root = entity.mesh || entity.view && entity.view.root || null;
          const x = entity.pos ? Number(entity.pos.x) : null;
          const z = entity.pos ? Number(entity.pos.z) : null;
          return {
            id: entity.id,
            stationId: entity.data && entity.data.stationId || null,
            archetypeGlb: entity.data && entity.data.archetypeGlb || null,
            assetState: root && root.userData && root.userData.authoredAssetState || 'missing-mesh',
            presented: hasPresentedSurface(root),
            x, z,
            distanceFromPlayerWU: (x === null || px === null) ? null
              : Math.round(Math.hypot(x - px, z - pz)),
          };
        })
        .filter((station) => station.stationId === 'station_helios' || station.archetypeGlb === 'place_station_trade_hub')
      : [];
    return { player: { x: px, z: pz }, criticalStations: stations,
      presentationUnknownCount: presentation.unknownCount(), presentationUnknownReasons: presentation.unknownReasons() };
  })()`);
}

// Passive, bounded evidence retained with each already-requested gate reply. Never load assets,
// update matrices, drain queues or infer that a nonpresented body is necessarily unadmitted.
export function createAuthoredGateEvidence(scene, render, owner, describeQueue) {
  const rows = [], states = Object.create(null);
  let shipCount = 0, otherStates = 0, textTruncated = false;
  const text = value => {
    if (value == null) return null;
    const result = String(value);
    if (result.length > 160) textTruncated = true;
    return result.slice(0, 160);
  };
  const number = value => Number.isFinite(value) ? value : null;
  const pose = value => ({ x: number(value?.x), y: number(value?.y), z: number(value?.z) });
  const inPicture = pos => {
    const p = render?.camera?.projectionMatrix?.elements, v = render?.camera?.matrixWorldInverse?.elements;
    if (!p || !v || !pos) return null;
    const at = owner?._frameMembrane?.toLocal?.(pos, { x: 0, z: 0 }) || pos;
    const view = [0, 1, 2].map(i => v[i] * at.x + v[i + 8] * at.z + v[i + 12]);
    const [x, y, w] = [0, 1, 3].map(i => p[i] * view[0] + p[i + 4] * view[1] + p[i + 8] * view[2] + p[i + 12]);
    return Number.isFinite(w) ? w > 0 && Math.abs(x) <= w && Math.abs(y) <= w : null;
  };
  const queuePlace = id => {
    const at = owner?._meshBuildQueue?.indexOf(id, owner._meshBuildQueueHead) ?? -1;
    return at < 0 ? null : at - owner._meshBuildQueueHead + 1;
  };
  return {
    add(entity, root, assetState, presented) {
      shipCount++;
      const key = text(assetState);
      if (Object.hasOwn(states, key)) states[key]++;
      else if (Object.keys(states).length < 32) states[key] = 1;
      else otherStates++;
      if (rows.length >= 32) return;
      rows.push({ id: text(entity.id), assetState: key, presented,
        generation: number(entity.occupantGeneration),
        boundId: text(root?.userData?.presentationEntityId),
        boundGeneration: number(root?.userData?.presentationOccupantGeneration),
        exclusion: presented ? null : !root ? 'missing-root'
          : root.visible === false ? 'root-hidden' : 'no-presented-surface',
        rootVisible: root ? root.visible !== false : null,
        entityPose: pose(entity.pos), rootPose: pose(root?.position),
        presentationTier: text(entity.activity?.presentationTier),
        buildQueued: owner?._meshBuildQueuedIds?.has(entity.id) ?? null,
        queuePlace: queuePlace(entity.id), inPicture: inPicture(entity.pos),
        buildError: text(entity._meshBuildLastError),
        retryAtSim: number(entity._meshBuildRetryAtSim),
        preparePhase: text(root?.userData?.authoredPreparePhase),
      });
    },
    snapshot() {
      const cached = scene?.userData?.authoredUpgradeDiagnostics;
      const scheduler = describeQueue?.(scene, { activeOnly: true });
      const jobs = Array.isArray(cached?.jobs) ? cached.jobs : [];
      // Cached diagnostics describe started/settled jobs, NOT queued/held scheduler state.
      const recentJobs = jobs.slice(-8).map(job => ({
        entityId: text(job?.entityId), key: text(job?.key), status: text(job?.status),
        startedAtMs: number(job?.startedAtMs), endedAtMs: number(job?.endedAtMs),
        durationMs: number(job?.durationMs),
      }));
      return { assetStates: states, otherStateCount: otherStates, ships: rows,
        worldSubmittedFrames: number(render?.worldSubmittedFrames),
        meshBuilds: number(owner?._meshBuildQueuedIds?.size),
        openingStage: text(owner?._openingCastStage),
        reconciling: owner ? !!owner._reconcileIter : null,
        // Compare two replies: did the service run, and did any body get a model?
        building: owner ? {
          passes: number(owner._residencySweepBeatStamp),
          servicedAgoMs: number(Math.round(performance.now() - owner._flightMaintenance?.servicedAt)),
          mounted: number(owner._meshes?.size), mountChanges: number(owner._meshesVersion),
          lateSkips: number(owner._meshBuildLateSkips),
          streamingHeld: owner._loadSession?.holds?.deferMeshStreaming === true,
        } : null,
        shipRowsTruncated: shipCount > rows.length, textTruncated,
        queue: cached ? { source: 'cached-started-job-diagnostics',
          pendingAndHoldStateAvailable: scheduler?.present === true,
          scheduler: scheduler?.present ? scheduler : undefined,
          activeJobs: number(cached.activeJobs), activeAdmissionSlots: number(cached.activeAdmissionSlots),
          recentJobs, jobRowsTruncated: jobs.length > recentJobs.length,
        } : null,
      };
    },
  };
}

// A slow screen and a stuck queue both end with ships that have no model. Say which it was.
export function describeModelQueueMovement(first, last) {
  const a = first?.evidence, b = last?.evidence;
  if (!a?.building || !b?.building) return null;
  const waiting = b.ships.filter(ship => ship.inPicture && !ship.presented).map(ship => {
    const reason = ship.buildError ? `failed: ${ship.buildError.slice(0, 40)}`
      : ship.queuePlace ? `place ${ship.queuePlace}`
        : ship.exclusion === 'missing-root' ? 'never queued' : ship.preparePhase || ship.assetState;
    return `${ship.id} ${reason}`;
  });
  return `${b.worldSubmittedFrames - a.worldSubmittedFrames} pictures, `
    + `${b.building.passes - a.building.passes} build turns, `
    + `${b.building.mountChanges - a.building.mountChanges} models added or removed, `
    + `${a.meshBuilds} then ${b.meshBuilds} waiting`
    + (b.building.streamingHeld ? ', streaming held' : '')
    + (waiting.length ? `; in the picture without a model: ${waiting.slice(0, 5).join(', ')}` : '');
}

// Serialized into the page. The structural mirror can lag a packet, including
// across ID reuse. Match the renderer's current owner once per ID. Never fall
// back to an entity's old mesh when the renderer has unmounted its root.
function presentedShips(state, renderer) {
  const rows = new Map();
  for (const e of state?.entityList || []) if (e?.type === 'ship') rows.set(e.id, e);
  const view = state?.render?.combatActors;
  if (view?.active) for (const e of view.entities.values()) if (e.type === 'ship') rows.set(e.id, e);
  const meshes = state?.render?.meshes;
  const world = window.SF?.registry?.get?.('render')?._presentationWorld;
  const ships = [];
  for (const [id, mirror] of rows) {
    const entity = renderer ? renderer.resolveWorldPresentationEntity(state, id) : mirror;
    if (entity?.type !== 'ship' || entity.alive === false) continue;
    const root = meshes ? meshes.get(id) : entity.mesh || entity.view?.root;
    const data = root?.userData;
    const generation = entity.occupantGeneration ?? world?.handleForEntityId(id)?.sourceGeneration ?? null;
    const stale = root && ((data?.presentationEntityId != null && data.presentationEntityId !== id)
      || (data?.presentationOccupantGeneration != null && data.presentationOccupantGeneration !== generation)
      || (renderer && !renderer.presentationMeshMatchesEntity(entity, root, state)));
    // Still count a visible wrong-life root against the gate, never as authored.
    const assetState = stale ? 'wrong-ship-occupant' : data?.authoredAssetState || 'missing-mesh';
    ships.push({ entity, root, assetState });
  }
  return ships;
}

function shipOwnerModule() {
  return `window.SF?.state?.render?.meshes || window.SF?.state?.render?.combatActors?.active
    ? import('./src/render/renderer.js') : null`;
}

function collectAuthoredGateSnapshot(cdp) {
  return evalJson(cdp, `(async () => {
    const [THREE, renderer] = await Promise.all([
      window.SF?.state?.render?.scene && window.SF.state.render.camera ? import('three') : null,
      ${shipOwnerModule()},
    ]);
    const state = window.SF?.state || null;
    const ships = (${presentedShips.toString()})(state, renderer);
    return ${authoredGateExpression()};
  })()`);
}

function authoredGateExpression(withScheduler = false) {
  return `(() => {
    const presentation = (${createAuthoredPresentationReader.toString()})(THREE, state?.render?.camera, state?.render?.scene);
    const hasPresentedSurface = root => presentation.hasPresentedSurface(root);
    const evidence = (${createAuthoredGateEvidence.toString()})(
      state?.render?.scene, state?.render, window.SF?.registry?.get?.('render'),
      ${withScheduler ? 'parts.describeAuthoredUpgradeQueue' : 'null'});
    let authoredShipCount = 0;
    let presentedShipCount = 0;
    let playerState = 'missing';
    for (const { entity, root, assetState } of ships) {
      const presented = hasPresentedSurface(root);
      evidence.add(entity, root, assetState, presented);
      if (presented) presentedShipCount++;
      if (presented && assetState === 'authored') authoredShipCount++;
      if (state && entity.id === state.playerId) playerState = assetState;
    }

    return {
      presentationUnknownCount: presentation.unknownCount(),
      presentationUnknownReasons: presentation.unknownReasons(),
      mode: state && state.mode || null,
      tick: state && state.tick || 0,
      shipCount: ships.length,
      presentedShipCount,
      authoredShipCount,
      playerState,
      evidence: evidence.snapshot(),
      view: {
        requestedZoom: Number.isFinite(state?.camera?.zoom) ? state.camera.zoom : null,
        fov: state?.render?.camera?.fov ?? null,
        aspect: state?.render?.camera?.aspect ?? null,
        projectionMatrix: state?.render?.camera?.projectionMatrix?.elements?.slice(0, 16) || null,
        matrixWorldInverse: state?.render?.camera?.matrixWorldInverse?.elements?.slice(0, 16) || null,
      },
    };
  })()`;
}

export async function collectAuthoredReport(cdp, expandedZoom = null) {
  return evalJson(cdp, `${authoredReportReader(expandedZoom)}.then(read => read())`);
}

export async function prepareLiveShipReader(cdp) {
  const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', {
    expression: authoredReportReader(), awaitPromise: true,
  });
  if (exceptionDetails) throw new Error(describeException(exceptionDetails));
  assert.ok(result?.objectId && result.type === 'function', 'live ship reader was not prepared');
  return result.objectId;
}

async function readPreparedShips(cdp, objectId, zoom) {
  const { result, exceptionDetails } = await cdp.send('Runtime.callFunctionOn', {
    objectId, returnByValue: true,
    functionDeclaration: `function () {
      const start = performance.now(), observation = this(${JSON.stringify(zoom)});
      observation.snapshot.readMs = Math.round(performance.now() - start);
      return JSON.stringify(observation);
    }`,
  });
  if (exceptionDetails) throw new Error(describeException(exceptionDetails));
  return JSON.parse(result.value);
}

function authoredReportReader(expandedZoom) {
  // Resolve all modules before observing the world. The gate and detailed report
  // then read one live picture synchronously, with no await or render in between.
  const prepare = expandedZoom === undefined;
  const gate = expandedZoom === null ? 'const snapshot = null;' : `
    const snapshot = ${authoredGateExpression(true)};
    if (!Number.isFinite(zoom) || !(${shipGateReady.toString()})(snapshot, ${MIN_AUTHORED_SHIPS}, zoom)) {
      return { snapshot, report: null };
    }`;
  return `(async () => {
    const requiredPlayerModularSlots = ${JSON.stringify(REQUIRED_PLAYER_MODULAR_SLOTS)};
    const requiredPlayerWholeShipSlots = ${JSON.stringify(REQUIRED_PLAYER_WHOLE_SHIP_SLOTS)};
    const authoredBodyProof = ${JSON.stringify(AUTHORED_BODY_PROOF)};
    const [THREE, policy, batch, parts, renderer] = ${prepare} || window.SF?.state?.render?.scene ? await Promise.all([
      import('three'), import('./src/render/rigidOpaqueBatchPolicy.js'),
      import('./src/render/materialBatchKey.js'), import('./src/render/partsLibrary.js'),
      ${prepare ? "import('./src/render/renderer.js')" : shipOwnerModule()},
    ]) : [null, {}, {}, {}, null];
    const { isRigidOpaqueBatchableSurface, rigidOpaqueMaterialProgramKey } = policy;
    const { instancePoolIdentity } = batch;
    const { visitAuthoredInstancePoolOwnerSlots } = parts;
    // Only modules and static probe policy survive between calls. Always read
    // the live world after input, even if the worker replaced the whole state.
    return function readShips(zoom = ${JSON.stringify(expandedZoom)}) {
    const state = window.SF?.state || null;
    const scene = state && state.render && state.render.scene || null;
    const ships = (${presentedShips.toString()})(state, state?.render?.meshes || state?.render?.combatActors?.active ? renderer : null);
    ${gate}
    const presentation = (${createAuthoredPresentationReader.toString()})(THREE, state?.render?.camera, state?.render?.scene);
    const hasPresentedSurface = root => presentation.hasPresentedSurface(root);
    const inspectPoolEligibility = ${inspectLegacyPackagePoolEligibility.toString()};
    const loaderDiagnostics = { available: false, skipped: true, error: 'collected in the explicit authored asset catalog step' };
    const instancePools = [];
    const submittedPoolSlotTokens = new Set();
    let staticBatchCount = 0;
    if (scene) {
      scene.traverse((object) => {
        if (object && object.isInstancedMesh && object.userData && object.userData.spacefaceInstancePool) {
          const key = object.userData.spacefaceInstancePoolKey || null;
          const chunk = Number(object.userData.spacefaceInstancePoolChunk) || 0;
          const submittedSlotMatrices = submittedInstancePoolSlots(object);
          const submittedSlots = submittedSlotMatrices.map((slot) => slot.index);
          for (const index of submittedSlots) submittedPoolSlotTokens.add(poolSlotToken(key, chunk, index));
          instancePools.push({
            name: object.name || '',
            key,
            chunk,
            count: object.count || 0,
            visible: object.visible !== false,
            sceneParented: isDescendantOf(object, scene),
            submittedSlots,
            submittedSlotMatrices,
            submittedSlotCount: submittedSlots.length,
          });
        } else if (object && object.isMesh && object.userData && object.userData.spacefaceStaticBatch) {
          staticBatchCount++;
        }
      });
    }
    const reports = ships.map((ship) => inspectShip(ship, state)).filter(Boolean);
    const presentedShips = reports.filter((entry) => entry.presented);
    const authoredShips = presentedShips.filter((entry) => entry.state === 'authored');
    const player = reports.find((entry) => entry.id === state.playerId) || null;
    const criticalStations = state && Array.isArray(state.entityList)
      ? state.entityList.filter((entity) => entity && entity.type === 'station' && entity.alive !== false)
        .map((entity) => {
          const root = entity.mesh || entity.view && entity.view.root || null;
          return {
            id: entity.id,
            stationId: entity.data && entity.data.stationId || null,
            archetypeGlb: entity.data && entity.data.archetypeGlb || null,
            assetState: root && root.userData && root.userData.authoredAssetState || 'missing-mesh',
            presented: hasPresentedSurface(root),
          };
        })
        .filter((station) => station.stationId === 'station_helios' || station.archetypeGlb === 'place_station_trade_hub')
      : [];
    const nonReleasePartUrls = [...new Set(reports
      .flatMap((entry) => Object.values(entry.slots || {}).flat())
      .filter((url) => !String(url || '').startsWith('assets/ships/release/parts/')))];
    const packageRootsByPoolKey = new Map();
    for (const ship of reports) {
      if (!ship.presented) continue;
      for (const key of ship.packageSubmittedPoolKeys || []) {
        let roots = packageRootsByPoolKey.get(key);
        if (!roots) {
          roots = new Map();
          packageRootsByPoolKey.set(key, roots);
        }
        roots.set(ship.id, {
          id: ship.id,
          defId: ship.defId,
          trafficRole: ship.trafficRole,
          wholeShipBodyUrls: ship.wholeShipBodyUrls,
        });
      }
    }
    const packageShipPoolRoots = [...packageRootsByPoolKey.entries()].map(([key, roots]) => ({
      key,
      distinctAuthoredRootCount: roots.size,
      roots: [...roots.values()],
    })).sort((a, b) => a.key.localeCompare(b.key));
    const repeatedPackageShipPoolKeys = packageShipPoolRoots.filter((entry) => (
      entry.roots.filter(isFrequentShipRoot).length >= 2
    )).map((entry) => entry.key);
    const report = {
      presentationUnknownCount: presentation.unknownCount(),
      presentationUnknownReasons: presentation.unknownReasons(),
      mode: state && state.mode || null,
      tick: state && state.tick || 0,
      playerId: state && state.playerId || null,
      requestedZoom: state?.camera?.zoom ?? null,
      shipCount: ships.length,
      presentedShipCount: presentedShips.length,
      authoredShipCount: authoredShips.length,
      instancePoolCount: instancePools.length,
      instancePoolLiveCount: instancePools.reduce((sum, pool) => sum + pool.submittedSlotCount, 0),
      instancePools,
      packageShipPoolRoots,
      repeatedPackageShipPoolKeys,
      staticBatchCount,
      loaderDiagnostics,
      nonReleasePartUrls,
      player,
      criticalStations,
      authoredUpgradeDiagnostics: scene && scene.userData && scene.userData.authoredUpgradeDiagnostics || null,
      authoredShips,
      ships: reports,
    };
    return snapshot ? { snapshot, report } : report;

    function inspectShip({ entity, root, assetState }, state) {
      if (!root || !root.userData) return null;
      const data = root.userData || {};
      const authoredSlots = normalizeSlotMap(data.authoredSlots);
      const graphSlots = {};
      const partUrls = new Set();
      let meshCount = 0;
      let partObjectCount = 0;
      let instanceProxyCount = 0;
      let staticBatchCount = 0;
      const packageInstancePoolKeys = new Set();
      const packageSubmittedPoolKeys = new Set();
      const packagePoolSubmissions = [];
      const visibleDirectPackagePoolKeys = new Set();
      const packagePoolTextures = new Set();
      const childNames = [];
      const drawRows = new Map();
      const recordRow = (_, proxy, index) => drawRows.set(proxy, index);
      root.traverse((object) => {
        if (!object) return;
        if (scene) visitAuthoredInstancePoolOwnerSlots(scene, object, recordRow);
        if (object !== root && object.parent === root) childNames.push(object.name || '');
        if (object.isMesh) meshCount++;
        if (object.userData && object.userData.spacefaceInstanceProxy) instanceProxyCount++;
        if (object.isMesh
          && object.userData?.spacefaceInstancePoolKey
          && object.userData?.spacefaceRenderPackagePooled !== true
          && visibleThroughRoot(object, root)
          && materialIsVisible(object.material)) {
          visibleDirectPackagePoolKeys.add(object.userData.spacefaceInstancePoolKey);
        }
        if (object.userData?.spacefaceRenderPackagePooled === true) {
          const key = object.userData.spacefaceInstancePoolKey || null;
          if (key) {
            packageInstancePoolKeys.add(key);
            const chunk = Number(object.userData.spacefaceInstancePoolChunk) || 0;
            const index = drawRows.get(object) ?? -1;
            const submitted = Number.isInteger(index)
              && submittedPoolSlotTokens.has(poolSlotToken(key, chunk, index));
            try { object.updateWorldMatrix(true, false); } catch (_) {}
            packagePoolSubmissions.push({
              key,
              chunk,
              index,
              token: poolSlotToken(key, chunk, index),
              submitted,
              proxyMatrix: object.matrixWorld?.elements ? Array.from(object.matrixWorld.elements) : null,
              proxyIsInstanceProxy: object.userData?.spacefaceInstanceProxy === true,
              proxyIsRenderPackagePooled: object.userData?.spacefaceRenderPackagePooled === true,
              proxyIsMesh: object.isMesh === true,
              visibleThroughRoot: visibleThroughRoot(object, root) && materialIsVisible(object.material),
              directDrawSuppressed: null,
            });
            if (submitted) packageSubmittedPoolKeys.add(key);
          }
          collectMaterialTextures(object.material, packagePoolTextures);
        }
        if (object.userData && object.userData.spacefaceStaticBatch) staticBatchCount++;
        const urls = object.userData && Array.isArray(object.userData.spacefacePartUrls)
          ? object.userData.spacefacePartUrls
          : (object.userData && object.userData.spacefacePartUrl ? [object.userData.spacefacePartUrl] : []);
        if (!urls.length) return;
        partObjectCount++;
        for (const url of urls) {
          partUrls.add(url);
          const slot = slotFromUrl(url);
          if (!graphSlots[slot]) graphSlots[slot] = [];
          if (!graphSlots[slot].includes(url)) graphSlots[slot].push(url);
        }
      });
      for (const submission of packagePoolSubmissions) {
        submission.directDrawSuppressed = !visibleDirectPackagePoolKeys.has(submission.key);
      }
      const slotUrls = Object.values(authoredSlots).flat();
      const slotUrlsMissingFromGraph = slotUrls.filter((url) => !partUrls.has(url));
      const presentSlots = Object.keys(authoredSlots).filter((slot) => authoredSlots[slot].length > 0);
      const wholeShipBodyUrls = slotUrls.filter(isWholeShipUrl);
      const requiredPlayerSlots = wholeShipBodyUrls.length ? requiredPlayerWholeShipSlots : requiredPlayerModularSlots;
      const missingRequiredSlots = entity.id === state.playerId
        ? requiredPlayerSlots.filter((slot) => !presentSlots.includes(slot))
        : [];
      const bodyProof = inspectAuthoredBodyProof(root, entity);
      return {
        id: entity.id,
        defId: entity.data && entity.data.defId || null,
        trafficRole: entity.data && entity.data.trafficRole || null,
        scenarioActorId: entity.data && entity.data.scenarioActorId || null,
        team: entity.team,
        factionId: entity.factionId || null,
        presented: hasPresentedSurface(root),
        legacyPackagePoolEligibility: inspectPoolEligibility(root, isRigidOpaqueBatchableSurface, THREE.Object3D.prototype,
          { instancePoolIdentity, rigidOpaqueMaterialProgramKey }),
        state: assetState,
        mode: data.authoredAssetMode || null,
        compositionId: data.authoredCompositionId || null,
        childNames,
        slots: authoredSlots,
        graphSlots: normalizeSlotMap(graphSlots),
        requiredSlotMode: wholeShipBodyUrls.length ? 'whole-ship' : 'modular',
        requiredPlayerSlots: entity.id === state.playerId ? requiredPlayerSlots : [],
        wholeShipBodyUrls,
        missingRequiredSlots,
        slotUrlsMissingFromGraph,
        fallbackParts: Array.isArray(data.proceduralFallbackParts) ? data.proceduralFallbackParts.slice() : [],
        partObjectCount,
        meshCount,
        instanceProxyCount,
        packageInstancePoolKeys: [...packageInstancePoolKeys].sort(),
        packageSubmittedPoolKeys: [...packageSubmittedPoolKeys].sort(),
        packagePoolSubmissions,
        packagePoolTextureResidency: textureResidency(packagePoolTextures, state),
        staticBatchCount,
        authoredBodyProof: bodyProof,
      };
    }



    function inspectAuthoredBodyProof(root, entity) {
      const metrics = {
        ok: false,
        failures: [],
        thresholds: authoredBodyProof,
        entityRadius: roundFinite(Number(entity && entity.radius) || 0),
        bodySurfaceCount: 0,
        visibleBodySurfaceCount: 0,
        bodyTriangleCount: 0,
        bodyBounds: emptyBounds(),
        readabilitySurfaceCount: 0,
        visibleReadabilitySurfaceCount: 0,
        readabilityBounds: emptyBounds(),
        bodyRadiusRatio: 0,
        bodyDiagonalRatio: 0,
        bodyToReadabilityDiagonalRatio: null,
      };
      const Vector3 = root && root.position && root.position.constructor;
      if (!root || !Vector3) {
        metrics.failures.push({ reason: 'missing-root-or-vector' });
        return metrics;
      }
      const bodyBounds = makeBoundsAccumulator();
      const readabilityBounds = makeBoundsAccumulator();
      try {
        root.updateWorldMatrix(true, true);
      } catch (_) {}
      root.traverse((object) => {
        const poolProxy = object?.userData?.spacefaceRenderPackagePooled === true
          && object?.userData?.spacefaceInstanceProxy === true;
        if (!object || !(object.isMesh || poolProxy)) return;
        const urls = partUrlsForObject(object);
        const isReadability = !!(object.userData && object.userData.spacefaceReadabilityCore)
          || urls.some((url) => String(url || '').includes('readability/'));
        const isBody = urls.some(isAuthoredBodyUrl) && !isReadability;
        if (!isBody && !isReadability) return;
        const visible = presentation.isPresented(object, root);
        const bounds = meshWorldBounds(object, Vector3);
        if (!bounds.ok) return;
        if (isReadability) {
          metrics.readabilitySurfaceCount++;
          if (visible) metrics.visibleReadabilitySurfaceCount++;
          readabilityBounds.include(bounds);
        }
        if (isBody) {
          metrics.bodySurfaceCount++;
          if (visible) metrics.visibleBodySurfaceCount++;
          metrics.bodyTriangleCount += triangleCount(object.geometry);
          bodyBounds.include(bounds);
        }
      });
      metrics.bodyBounds = bodyBounds.summary();
      metrics.readabilityBounds = readabilityBounds.summary();
      const radius = Number(entity && entity.radius) || 0;
      metrics.bodyRadiusRatio = roundFinite(radius > 0 ? metrics.bodyBounds.radius / radius : 0);
      metrics.bodyDiagonalRatio = roundFinite(radius > 0 ? metrics.bodyBounds.diagonal / radius : 0);
      if (metrics.readabilityBounds.diagonal > 0) {
        metrics.bodyToReadabilityDiagonalRatio = roundFinite(metrics.bodyBounds.diagonal / metrics.readabilityBounds.diagonal);
      }
      if (metrics.bodySurfaceCount < authoredBodyProof.minSurfaceCount) {
        metrics.failures.push({
          reason: 'missing-authored-body-surface',
          bodySurfaceCount: metrics.bodySurfaceCount,
          minimum: authoredBodyProof.minSurfaceCount,
        });
      }
      if (metrics.visibleBodySurfaceCount < authoredBodyProof.minSurfaceCount) {
        metrics.failures.push({
          reason: 'missing-visible-authored-body-surface',
          visibleBodySurfaceCount: metrics.visibleBodySurfaceCount,
          minimum: authoredBodyProof.minSurfaceCount,
        });
      }
      if (radius > 0 && metrics.bodyRadiusRatio < authoredBodyProof.minRadiusRatio) {
        metrics.failures.push({
          reason: 'authored-body-radius-too-small',
          bodyRadiusRatio: metrics.bodyRadiusRatio,
          minimum: authoredBodyProof.minRadiusRatio,
        });
      }
      if (radius > 0 && metrics.bodyDiagonalRatio < authoredBodyProof.minDiagonalRatio) {
        metrics.failures.push({
          reason: 'authored-body-bounds-too-small',
          bodyDiagonalRatio: metrics.bodyDiagonalRatio,
          minimum: authoredBodyProof.minDiagonalRatio,
        });
      }
      if (metrics.readabilityBounds.diagonal > 0
        && metrics.bodyToReadabilityDiagonalRatio < authoredBodyProof.minBodyToReadabilityDiagonalRatio) {
        metrics.failures.push({
          reason: 'readability-shell-carrying-silhouette',
          bodyToReadabilityDiagonalRatio: metrics.bodyToReadabilityDiagonalRatio,
          minimum: authoredBodyProof.minBodyToReadabilityDiagonalRatio,
        });
      }
      metrics.ok = metrics.failures.length === 0;
      return metrics;
    }

    function partUrlsForObject(object) {
      if (!object || !object.userData) return [];
      if (Array.isArray(object.userData.spacefacePartUrls)) return object.userData.spacefacePartUrls.filter(Boolean);
      return object.userData.spacefacePartUrl ? [object.userData.spacefacePartUrl] : [];
    }

    function isAuthoredBodyUrl(url) {
      const text = String(url || '');
      return text.includes('/hulls/') || text.includes('/wholeships/') || text.includes('hero/kestrel');
    }

    function meshWorldBounds(object, Vector3) {
      const geometry = object && object.geometry;
      if (!geometry) return { ok: false };
      try {
        const position = geometry.getAttribute && geometry.getAttribute('position');
        const box = geometry.boundingBox || (position ? new THREE.Box3().setFromBufferAttribute(position) : null);
        if (!box) return { ok: false };
        object.updateWorldMatrix(true, false);
        const min = [Infinity, Infinity, Infinity];
        const max = [-Infinity, -Infinity, -Infinity];
        const point = new Vector3();
        for (const x of [box.min.x, box.max.x]) {
          for (const y of [box.min.y, box.max.y]) {
            for (const z of [box.min.z, box.max.z]) {
              point.set(x, y, z).applyMatrix4(object.matrixWorld);
              if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z)) {
                return { ok: false };
              }
              min[0] = Math.min(min[0], point.x); min[1] = Math.min(min[1], point.y); min[2] = Math.min(min[2], point.z);
              max[0] = Math.max(max[0], point.x); max[1] = Math.max(max[1], point.y); max[2] = Math.max(max[2], point.z);
            }
          }
        }
        return { ok: true, min, max };
      } catch (_) {
        return { ok: false };
      }
    }

    function makeBoundsAccumulator() {
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      return {
        include(bounds) {
          if (!bounds || !bounds.ok) return;
          for (let i = 0; i < 3; i++) {
            min[i] = Math.min(min[i], bounds.min[i]);
            max[i] = Math.max(max[i], bounds.max[i]);
          }
        },
        summary() {
          if (!min.every(Number.isFinite) || !max.every(Number.isFinite)) return emptyBounds();
          const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
          const diagonal = Math.hypot(size[0], size[1], size[2]);
          return {
            size: size.map(roundFinite),
            diagonal: roundFinite(diagonal),
            radius: roundFinite(diagonal * 0.5),
            maxAxis: roundFinite(Math.max(size[0], size[1], size[2])),
          };
        },
      };
    }

    function emptyBounds() {
      return { size: [0, 0, 0], diagonal: 0, radius: 0, maxAxis: 0 };
    }

    function triangleCount(geometry) {
      if (!geometry) return 0;
      const index = typeof geometry.getIndex === 'function' ? geometry.getIndex() : geometry.index;
      if (index && Number.isFinite(index.count)) return Math.floor(index.count / 3);
      const position = geometry.getAttribute && geometry.getAttribute('position');
      return position && Number.isFinite(position.count) ? Math.floor(position.count / 3) : 0;
    }

    function visibleThroughRoot(object, root) {
      for (let current = object; current; current = current.parent) {
        if (current.visible === false) return false;
        if (current === root) return true;
      }
      return false;
    }

    function materialIsVisible(material) {
      if (Array.isArray(material)) return material.some((entry) => !entry || entry.visible !== false);
      return !material || material.visible !== false;
    }

    function submittedInstancePoolSlots(pool) {
      if (!pool || pool.visible === false || !pool.parent || typeof pool.getMatrixAt !== 'function') return [];
      const Matrix4 = pool.matrixWorld?.constructor;
      if (typeof Matrix4 !== 'function') return [];
      const matrix = new Matrix4();
      const submitted = [];
      for (let index = 0; index < (Number(pool.count) || 0); index++) {
        pool.getMatrixAt(index, matrix);
        const determinant = matrix.determinant();
        if (Math.abs(determinant) > 1e-12) {
          submitted.push({ index, determinant, matrix: Array.from(matrix.elements) });
        }
      }
      return submitted;
    }

    function isDescendantOf(object, ancestor) {
      for (let current = object; current; current = current.parent) {
        if (current === ancestor) return true;
      }
      return false;
    }

    function poolSlotToken(key, chunk, index) {
      return String(key || '') + '|' + (Number(chunk) || 0) + '|' + Number(index);
    }

    function collectMaterialTextures(material, textures) {
      const materials = Array.isArray(material) ? material : material ? [material] : [];
      for (const entry of materials) {
        for (const value of Object.values(entry || {})) {
          if (value && value.isTexture) textures.add(value);
        }
        for (const uniform of Object.values(entry?.uniforms || {})) {
          if (uniform?.value?.isTexture) textures.add(uniform.value);
        }
      }
    }

    function textureResidency(textures, state) {
      const renderer = state?.render?.renderer;
      const values = [...textures];
      let resident = 0;
      for (const texture of values) {
        const properties = renderer?.properties?.get?.(texture);
        if (properties?.__webglTexture) resident++;
      }
      return {
        textures: values.length,
        resident,
        allResident: resident === values.length,
      };
    }

    function isFrequentShipRoot(root) {
      const defId = String(root?.defId || '').toLowerCase();
      const trafficRole = String(root?.trafficRole || '').toLowerCase();
      const urls = Array.isArray(root?.wholeShipBodyUrls) ? root.wholeShipBodyUrls : [];
      return defId === 'ship_wasp'
        || defId === 'ship_mule'
        || defId === 'ship_atlas'
        || trafficRole === 'hauler'
        || trafficRole === 'freighter'
        || urls.some((url) => /(?:wasp|helios_span)/i.test(String(url || '')));
    }

    function roundFinite(value) {
      return Number.isFinite(value) ? Number(value.toFixed(3)) : value;
    }

    function normalizeSlotMap(value) {
      const result = {};
      if (!value || typeof value !== 'object') return result;
      for (const [slot, urls] of Object.entries(value)) {
        result[slot] = Array.isArray(urls) ? [...new Set(urls)] : [];
      }
      return result;
    }

    function slotFromUrl(url) {
      const text = String(url || '');
      if (isWholeShipUrl(text)) return 'wholeShip';
      if (text.includes('/hulls/')) return 'hull';
      if (text.includes('/cockpits/')) return 'cockpit';
      if (text.includes('/engines/')) return 'engine';
      if (text.includes('/fins/')) return 'fin';
      if (text.includes('/weapons/')) return 'weapon';
      if (text.includes('/greebles/')) return 'greeble';
      if (text.includes('/gear/')) return 'gear';
      if (text.includes('/pods/')) return 'pod';
      return 'unknown';
    }

    function isWholeShipUrl(url) {
      return String(url || '').includes('/wholeships/');
    }

    }
  })()`;
}

export async function collectAdmittedAuthoredReport(cdp, admissionPassed, options = {}) {
  const now = typeof options.now === 'function' ? options.now : () => performance.now();
  const startedAtMs = now();
  let loaderDiagnostics = null, snapshotStartedAtMs = null;
  try {
  loaderDiagnostics = admissionPassed
    ? await collectAuthoredLoaderDiagnostics(cdp, options)
    : null;
  if (loaderDiagnostics && !loaderDiagnostics.available) {
    throw new Error(`[authored-assets] authored catalog diagnostics failed: ${JSON.stringify(loaderDiagnostics)}`);
  }
  cdp.setStageLabel('authored ship report snapshot');
  snapshotStartedAtMs = now();
  const report = options.admittedReport || await collectAuthoredReport(cdp);
  if (loaderDiagnostics) report.loaderDiagnostics = loaderDiagnostics;
  return report;
  } catch (error) {
    error.authoredShipDiagnostics = {
      reportPhase: snapshotStartedAtMs === null ? 'catalog' : 'ship-snapshot',
      collectionElapsedMs: Math.round(now() - startedAtMs),
      snapshotElapsedMs: snapshotStartedAtMs === null ? null : Math.round(now() - snapshotStartedAtMs),
      catalog: compactAuthoredCatalog(loaderDiagnostics),
    };
    throw error;
  }
}

// Keep the loader and the renderer in the live page. Dispatching one CDP
// evaluation per file let expensive software-rendered frames stall each
// admission. The same bounded scan also works over individual CDP requests
// for diagnostics that need a transport deadline on each URL.
async function readShipCatalog() {
  const state = window.SF && window.SF.state || null;
  const renderer = state && state.render && state.render.renderer || null;
  if (!renderer) return { available: false, error: 'renderer unavailable' };
  const [assetLoader, partsLibrary, releaseMode] = await Promise.all([
    import('./src/render/assetLoader.js'),
    import('./src/render/partsLibrary.js'),
    import('./src/render/releaseMode.js'),
  ]);
  const runtime = await assetLoader.getAuthoredAssetRuntimeInfo(renderer);
  const contract = partsLibrary.PART_LIBRARY_CONTRACT || {};
  const release = releaseMode.isReleaseAssetMode();
  const partRoot = release ? contract.releaseRoot : contract.root;
  const slots = contract.slots || {};
  const wholeShipFiles = [...new Set((typeof partsLibrary.shipArchetypesForPrecompile === 'function'
    ? partsLibrary.shipArchetypesForPrecompile() : [])
    .map((entry) => entry && entry.wholeShipFile)
    .filter((file) => file && (typeof partsLibrary.isPackagedLiveWholeShipFile !== 'function'
      || partsLibrary.isPackagedLiveWholeShipFile(file))))];
  const entries = Object.entries(slots).flatMap(([slot, files]) => (files || []).map((file) => ({
    slot, file, url: String(partRoot || 'assets/ships/parts/') + file, wholeShip: false,
  })));
  for (const file of wholeShipFiles) entries.push({
    slot: 'hull', file, url: String(partRoot || 'assets/ships/parts/') + file, wholeShip: true,
  });
  return { available: true, runtime, release, partRoot, entries };
}

async function readShipAsset(entry) {
  const state = window.SF && window.SF.state || null;
  const renderer = state && state.render && state.render.renderer || null;
  if (!renderer) return { loaded: false, unavailable: 'renderer unavailable' };
  const assetLoader = await import('./src/render/assetLoader.js');
  const record = await assetLoader.loadAuthoredPart(entry.url, {
    renderer, slot: entry.slot, optional: true,
  });
  if (record) return { loaded: true, assetId: record.assetId || null,
    primitiveCount: record.primitives ? record.primitives.length : 0,
    markerCount: record.markers ? record.markers.length : 0 };
  const diagnostic = await assetLoader.getAuthoredAssetDiagnostic(renderer,
    entry.url, entry.slot);
  return { loaded: false, name: diagnostic && diagnostic.name || 'LoadFailure',
    message: diagnostic && diagnostic.message || 'asset returned no authored blueprint' };
}

export async function collectAuthoredLoaderDiagnostics(cdp, { now = () => performance.now(), inPage = false } = {}) {
  cdp.setStageLabel('authored asset catalog');
  if (!inPage) {
    return scanShipCatalog(() => evalJson(cdp, `(${readShipCatalog})()`),
      entry => evalJson(cdp, `(${readShipAsset})(${JSON.stringify(entry)})`),
      AUTHORED_CATALOG_CONCURRENCY, now, null, entry => cdp.setStageLabel(`authored asset ${entry.url}`));
  }

  // Keep progress even if the page stops replying. This listener only records
  // evidence and never renews the command timeout or the report deadline.
  const tag = 'spaceface:catalog-progress';
  let progress = null;
  const off = cdp.onMessage(msg => {
    if (msg.method !== 'Runtime.consoleAPICalled' || msg.params?.args?.[0]?.value !== tag) return;
    try { progress = JSON.parse(msg.params.args[1].value); } catch { /* ignore malformed diagnostics */ }
  });
  try {
    return await evalJson(cdp, `(${scanShipCatalog})(${readShipCatalog}, ${readShipAsset},
      ${AUTHORED_CATALOG_CONCURRENCY}, () => performance.now(),
      progress => console.debug(${JSON.stringify(tag)}, JSON.stringify(progress)))`);
  } catch (error) {
    return { available: false, error: error.message, progress };
  } finally {
    off();
  }
}

async function scanShipCatalog(describe, load, concurrency, now, record, label) {
  const startedAtMs = now();
  const progress = {
    catalogElapsedMs: null,
    totalEntries: 0,
    completedEntries: 0,
    lastCompletedUrl: null,
    lastCompletedMs: null,
    maxCompletedUrl: null,
    maxCompletedMs: 0,
    failedEntryIndex: null,
    failedUrl: null,
    failedAssetMs: null,
    inFlightAtFailure: 0,
    drainedInFlight: 0,
    elapsedMs: null,
  };
  const elapsedMs = () => Math.max(0, now() - startedAtMs);
  const roundedMs = (value) => Math.round(value * 100) / 100;
  try {
    const catalog = await describe();
    progress.catalogElapsedMs = roundedMs(elapsedMs());
    if (!catalog || !catalog.available) {
      progress.elapsedMs = roundedMs(elapsedMs());
      return { ...(catalog || { error: 'asset catalog unavailable' }), available: false, progress };
    }
    progress.totalEntries = catalog.entries.length;

    const active = new Map();
    const loaded = [];
    const wholeShipLoaded = [];
    const failures = [];
    const wholeShipFailures = [];
    let nextIndex = 0;
    let firstFailure = null;
    const runWorker = async () => {
      while (!firstFailure) {
        const index = nextIndex++;
        if (index >= catalog.entries.length) return;
        const entry = catalog.entries[index];
        label?.(entry);
        const assetStartedAtMs = now();
        let result;
        active.set(index, entry.url);
        if (record && (index < concurrency || index % 8 === 0)) {
          record({ ...progress, active: [...active.values()], elapsedMs: roundedMs(elapsedMs()) });
        }
        try {
          result = await load(entry);
        } catch (error) {
          if (!firstFailure) {
            firstFailure = { error, index, url: entry.url };
            progress.failedEntryIndex = index + 1;
            progress.failedUrl = entry.url;
            progress.failedAssetMs = roundedMs(Math.max(0, now() - assetStartedAtMs));
            progress.inFlightAtFailure = Math.max(0, active.size - 1);
          }
          return;
        } finally {
          active.delete(index);
          if (firstFailure && index !== firstFailure.index) progress.drainedInFlight++;
        }
        const assetElapsedMs = roundedMs(Math.max(0, now() - assetStartedAtMs));
        progress.completedEntries++;
        progress.lastCompletedUrl = entry.url;
        progress.lastCompletedMs = assetElapsedMs;
        if (assetElapsedMs >= progress.maxCompletedMs) {
          progress.maxCompletedUrl = entry.url;
          progress.maxCompletedMs = assetElapsedMs;
        }
        if (result.loaded) {
          (entry.wholeShip ? wholeShipLoaded : loaded).push({
            slot: entry.wholeShip ? 'wholeShip' : entry.slot,
            url: entry.url,
            assetId: result.assetId,
            primitiveCount: result.primitiveCount,
            markerCount: result.markerCount,
          });
        } else {
          const failure = {
            slot: entry.wholeShip ? 'wholeShip' : entry.slot,
            url: entry.url,
            name: result.name || 'LoadFailure',
            message: result.message || result.unavailable || 'asset returned no authored blueprint',
          };
          (entry.wholeShip ? wholeShipFailures : failures).push(failure);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, catalog.entries.length) }, runWorker));
    if (firstFailure) throw firstFailure.error;
    const declaredPartCount = catalog.entries.filter((entry) => !entry.wholeShip).length;
    const wholeShipDeclaredCount = catalog.entries.length - declaredPartCount;
    progress.elapsedMs = roundedMs(elapsedMs());
    return {
      available: true,
      runtime: catalog.runtime,
      release: catalog.release,
      partRoot: catalog.partRoot,
      declaredCount: catalog.entries.length,
      declaredPartCount,
      loadedCount: loaded.length + wholeShipLoaded.length,
      loadedSlots: loaded.reduce((slots, entry) => {
        slots[entry.slot] = (slots[entry.slot] || 0) + 1;
        return slots;
      }, {}),
      wholeShipDeclaredCount,
      wholeShipLoadedCount: wholeShipLoaded.length,
      wholeShipFailureCount: wholeShipFailures.length,
      failureCount: failures.length + wholeShipFailures.length,
      failures: [...failures, ...wholeShipFailures].slice(0, 12),
      progress,
    };
  } catch (error) {
    progress.elapsedMs = roundedMs(elapsedMs());
    return {
      available: false,
      error: error && error.message ? error.message : String(error),
      progress,
    };
  }
}

async function forceShipRender(cdp) {
  await evalVoid(cdp, `(async () => {
    const sf = window.SF || null;
    const state = sf && sf.state || null;
    const render = state && state.render || null;
    if (!state || !render || !render.scene || !render.renderer || !render.camera) return;
    if (typeof render.warmPostProcess !== 'function') {
      throw new Error('authored asset probe requires the production-owned render epoch');
    }
    await render.warmPostProcess();
  })()`);
}

function isBootReady(cdp) {
  return evalJson(cdp, `(() => {
    const sf = window.SF || null;
    const state = sf?.state || null;
    const render = state?.render || null;
    return {
      ready: !!(sf && state && sf.bus && render && render.renderer),
      href: window.location.href,
      readyState: document.readyState,
      hasSF: !!sf,
      hasState: !!state,
      hasBus: !!(sf && sf.bus),
      hasRender: !!render,
      hasRenderer: !!(render && render.renderer),
    };
  })()`);
}

async function installStartupTrace(cdp) {
  await evalVoid(cdp, `(async () => {
    const sf = window.SF || null;
    if (!sf || !sf.bus || !sf.state || window.__SF_AUTHORED_ASSET_STARTUP_TRACE__) return;
    const trace = [];
    const [THREE, renderer] = await Promise.all([import('three'), import('./src/render/renderer.js')]);
    const snapshot = (label, detail = {}) => {
      const state = sf.state || {};
      const presentation = (${createAuthoredPresentationReader.toString()})(THREE, state.render?.camera, state.render?.scene);
      const hasPresentedSurface = root => presentation.hasPresentedSurface(root);
      const ships = (${presentedShips.toString()})(state, renderer);
      const states = {};
      let presentedShipCount = 0;
      let authoredPresentedCount = 0;
      for (const { root, assetState } of ships) {
        states[assetState] = (states[assetState] || 0) + 1;
        if (hasPresentedSurface(root)) {
          presentedShipCount++;
          if (assetState === 'authored') authoredPresentedCount++;
        }
      }
      const playerState = ships.find(ship => ship.entity.id === state.playerId)?.assetState ?? 'missing-mesh';
      const criticalStations = Array.isArray(state.entityList)
        ? state.entityList.filter((entity) => entity && entity.type === 'station' && entity.alive !== false)
          .map((entity) => {
            const root = entity.mesh || entity.view && entity.view.root || null;
            return {
              id: entity.id,
              stationId: entity.data && entity.data.stationId || null,
              archetypeGlb: entity.data && entity.data.archetypeGlb || null,
              assetState: root && root.userData && root.userData.authoredAssetState || 'missing-mesh',
              presented: hasPresentedSurface(root),
            };
          })
          .filter((station) => station.stationId === 'station_helios' || station.archetypeGlb === 'place_station_trade_hub')
        : [];
      trace.push({
        label,
        mode: state.mode || null,
        tick: state.tick || 0,
        shipCount: ships.length,
        presentedShipCount,
        authored: authoredPresentedCount,
        states,
        nonAuthored: Math.max(0, presentedShipCount - authoredPresentedCount),
        pendingInvisibleAdmissions: Math.max(0, ships.length - presentedShipCount),
        presentationUnknownCount: presentation.unknownCount(),
        presentationUnknownReasons: presentation.unknownReasons(),
        playerState,
        criticalStations,
        ...detail,
      });
    };

    window.__SF_AUTHORED_ASSET_STARTUP_TRACE__ = trace;
    sf.bus.on('mode:changed', () => snapshot('mode:changed'));
    sf.bus.on('game:started', () => snapshot('game:started'));
    sf.bus.on('game:startFailed', (payload) => snapshot('game:startFailed', {
      error: payload && payload.error ? String(payload.error) : null,
    }));
    snapshot('installed');
  })()`);
}

async function getStartupTrace(cdp) {
  return evalJson(cdp, `(() => window.__SF_AUTHORED_ASSET_STARTUP_TRACE__ || [])()`);
}

function isPlayable(cdp) {
  return evalJson(cdp, `(() => {
    const sf = window.SF || null;
    const state = sf && sf.state || null;
    const player = state && state.entities && state.entities.get(state.playerId);
    return {
      ready: !!(state && state.mode === 'flight' && player && player.alive !== false && player.mesh),
      mode: state && state.mode || null,
      playerId: state && state.playerId || null,
      hasPlayer: !!player,
      playerAlive: !!(player && player.alive !== false),
      hasPlayerMesh: !!(player && player.mesh),
      entityCount: state && state.entities && state.entities.size || 0,
      tick: state && state.tick || 0,
    };
  })()`);
}

function getTick(cdp, minimum) {
  return evalJson(cdp, `(() => ({ tick: window.SF && window.SF.state ? window.SF.state.tick : 0 }))()`)
    .then((value) => value.tick >= minimum);
}

function collectPageIssues(cdp) {
  const issues = [];
  const warnings = [];
  cdp.onMessage((msg) => {
    if (msg.method === 'Runtime.exceptionThrown') {
      const text = msg.params && msg.params.exceptionDetails
        ? (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text || 'exception')
        : 'exception';
      issues.push({ type: 'pageerror', text });
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params && msg.params.type === 'error') {
      const text = (msg.params.args || []).map((arg) => arg.value || arg.description || '').join(' ');
      const issue = { type: 'error', text };
      if (!isIgnorablePageIssue(issue)) issues.push(issue);
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params && msg.params.type === 'warning') {
      const text = (msg.params.args || []).map((arg) => arg.value || arg.description || '').join(' ');
      warnings.push({ type: 'warning', text });
    } else if (msg.method === 'Log.entryAdded' && msg.params && msg.params.entry && msg.params.entry.level === 'error') {
      const entry = msg.params.entry;
      // The probe server runs unmounted (SPACEFACE_PLAYER_STORE_DIR: ''), so the app's boot
      // store probe logs a resource 404/abort against a route that is absent by design — same
      // class the shared collector swallows in browser-issues.mjs. Keyed on entry.url so a
      // genuine missing authored asset (a different URL) still lands as an error.
      if (!isAbsentPlayerStoreEntry(entry)) {
        const issue = { type: 'error', text: entry.text || '' };
        if (!isIgnorablePageIssue(issue)) issues.push(issue);
      }
    } else if (msg.method === 'Log.entryAdded' && msg.params && msg.params.entry && msg.params.entry.level === 'warning') {
      warnings.push({ type: 'warning', text: msg.params.entry.text || '' });
    }
  });
  return {
    errorIssues() {
      return issues.slice(0, 8);
    },
    warningIssues() {
      return warnings.slice(0, 12);
    },
  };
}

function isIgnorablePageIssue(issue) {
  const text = String(issue && issue.text || '').trim();
  return /^(?:THREE\.)+WebGLProgram: Shader Error (?:0|1282) - VALIDATE_STATUS false/.test(text)
    && /Program Info Log:\s*$/.test(text);
}

function isAbsentPlayerStoreEntry(entry) {
  const url = String(entry && entry.url || '').split('?')[0];
  return url.endsWith('/__spaceface_player_store');
}

async function captureScreenshot(cdp, file) {
  const shot = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 90 });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.from(shot.data, 'base64'));
}

async function collectBrowserIdentity(cdp) {
  const version = await cdp.send('Browser.getVersion');
  const webgl = await evalJson(cdp, `(() => {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!context) return { available: false, vendor: null, renderer: null };
    const debug = context.getExtension('WEBGL_debug_renderer_info');
    const maskedVendor = String(context.getParameter(context.VENDOR) || '');
    const maskedRenderer = String(context.getParameter(context.RENDERER) || '');
    return {
      available: true,
      debugExtensionAvailable: !!debug,
      vendor: debug ? String(context.getParameter(debug.UNMASKED_VENDOR_WEBGL) || '') : maskedVendor,
      renderer: debug ? String(context.getParameter(debug.UNMASKED_RENDERER_WEBGL) || '') : maskedRenderer,
      maskedVendor,
      maskedRenderer,
    };
  })()`);
  return {
    product: version.product || null,
    userAgent: version.userAgent || null,
    jsVersion: version.jsVersion || null,
    protocolVersion: version.protocolVersion || null,
    webgl,
  };
}

function writeJsonReport(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function writeTextReport(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, value, 'utf8');
}

async function waitFor(cdp, predicate, timeoutMs, label) {
  const started = Date.now();
  let last = null;
  while (Date.now() - started < timeoutMs) {
    last = await predicate(cdp);
    if (last === true || (last && last.ready !== false)) return last;
    await sleep(150);
  }
  throw new Error(`timeout waiting for ${label}; last=${JSON.stringify(last)}`);
}

async function evalVoid(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(describeException(result.exceptionDetails));
}

async function evalJson(cdp, expression) {
  const wrapped = `Promise.resolve(${expression}).then((value) => JSON.stringify(value))`;
  const result = await cdp.send('Runtime.evaluate', {
    expression: wrapped,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) throw new Error(describeException(result.exceptionDetails));
  return JSON.parse(result.result && result.result.value || '{}');
}

function describeException(details) {
  return details && (details.exception && details.exception.description || details.text) || 'Runtime.evaluate failed';
}

export async function startFreshServer(options = {}) {
  const selectPort = options.findFreePort || findFreePort;
  const launchServer = options.spawnServer || spawnProbeServer;
  const awaitReady = options.waitForReachable || waitForReachable;
  const port = await selectPort(8521);
  const url = `http://127.0.0.1:${port}/`;
  const child = launchServer(port);
  const server = {
    baseUrl: url,
    port,
    child,
    kill: () => child.kill(),
    ready: null,
  };
  // Defer readiness work one turn so the caller owns the child and exact port before any
  // synchronous or asynchronous readiness failure can escape.
  server.ready = Promise.resolve().then(() => awaitReady(url, child));
  return server;
}

function spawnProbeServer(port) {
  const child = spawn(process.execPath, ['server.js', String(port)], {env: { ...process.env, SPACEFACE_PLAYER_STORE_DIR: '' }, 
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let output = '';
  const capture = (chunk) => { output = (output + String(chunk)).slice(-4000); };
  child.stdout.on('data', capture);
  child.stderr.on('data', capture);
  child.probeOutput = () => output.trim();
  return child;
}

async function waitForReachable(url, child) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (child.exitCode != null) {
      throw new Error(`Dev server exited before becoming reachable at ${url}\n${child.probeOutput ? child.probeOutput() : ''}`);
    }
    if (await reachable(url, Math.max(1, Math.min(1000, deadline - Date.now())))) return;
    await sleep(Math.min(250, Math.max(0, deadline - Date.now())));
  }
  child.kill();
  throw new Error(`Dev server did not become reachable at ${url}`);
}

async function findFreePort(start) {
  for (let port = start; port < start + 200; port++) {
    if (await isPortFree(port)) return port;
  }
  throw new Error(`No free local port found starting at ${start}`);
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const probe = createNetServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.listen(port, '127.0.0.1');
  });
}

async function reachable(url, timeoutMs) {
  try {
    const res = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(timeoutMs) });
    return !!res.ok;
  } catch (_) {
    return false;
  }
}

async function spawnChrome(debugPort, profileDir) {
  const chromePath = await findChrome();
  const child = spawn(chromePath, [
    '--headless=new',
    // The hosted Linux runners have no GPU. Use the same WebGL2 device as the title check.
    ...(process.env.GITHUB_ACTIONS === 'true' && process.platform === 'linux'
      ? ['--disable-gpu', '--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader'] : []),
    '--no-sandbox',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-crash-reporter',
    '--disable-breakpad',
    '--disable-gpu-shader-disk-cache',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--disable-features=OptimizationGuideModelDownloading,OptimizationHints',
    `--user-data-dir=${profileDir}`,
    `--window-size=${WIDTH},${HEIGHT}`,
    `--remote-debugging-port=${debugPort}`,
    'about:blank',
  ], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  if (child.stdout) child.stdout.resume();
  if (child.stderr) child.stderr.resume();
  return child;
}

async function findChrome() {
  // Explicit overrides first: probes on unusual hosts name their binary.
  for (const override of [process.env.SPACEFACE_BROWSER_EXE, process.env.CHROME_PATH, process.env.CHROME_BIN]) {
    if (override && existsSync(override)) return override;
  }
  const candidates = process.platform === 'win32' ? [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ] : process.platform === 'darwin' ? [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ] : [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
    '/snap/bin/chromium',
  ];
  const found = candidates.find((candidate) => candidate && existsSync(candidate));
  if (found) return found;
  // The CI browser shards install Playwright's bundled Chromium and carry no system Chrome;
  // resolve the exact binary playwright installed rather than pinning a cache revision here.
  try {
    const { chromium } = await loadPlaywright();
    const executable = chromium && typeof chromium.executablePath === 'function' ? chromium.executablePath() : null;
    if (executable && existsSync(executable)) return executable;
  } catch (_) { /* Playwright runtime unavailable — fall through to the cache scan */ }
  // Last resort: scan the browser cache directly (a minimal host can carry a warm cache
  // without the playwright package resolvable).
  const cacheRoot = process.env.PLAYWRIGHT_BROWSERS_PATH
    || (process.platform === 'win32' && process.env.LOCALAPPDATA
      ? join(process.env.LOCALAPPDATA, 'ms-playwright')
      : process.platform === 'darwin'
        ? join(homedir(), 'Library', 'Caches', 'ms-playwright')
        : join(homedir(), '.cache', 'ms-playwright'));
  if (existsSync(cacheRoot)) {
    // Layout names differ across Playwright revisions (chrome-win vs chrome-win64).
    const relativeExes = process.platform === 'win32'
      ? ['chrome-win/chrome.exe', 'chrome-win64/chrome.exe']
      : process.platform === 'darwin'
        ? ['chrome-mac/Chromium.app/Contents/MacOS/Chromium', 'chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing']
        : ['chrome-linux/chrome'];
    for (const entry of readdirSync(cacheRoot).filter((name) => /^chromium-/.test(name)).sort().reverse()) {
      for (const rel of relativeExes) {
        const candidate = join(cacheRoot, entry, rel);
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  throw new Error('Chrome or Edge executable not found for authored asset live probe');
}

async function connectCdp(debugPort) {
  let wsUrl = null;
  const deadline = Date.now() + 36000;
  while (Date.now() < deadline) {
    try {
      const tabs = await (await fetch(`http://127.0.0.1:${debugPort}/json`, {
        signal: AbortSignal.timeout(Math.max(1, Math.min(1000, deadline - Date.now()))),
      })).json();
      const page = tabs.find((tab) => tab.type === 'page');
      if (page && page.webSocketDebuggerUrl) {
        wsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch (_) {}
    await sleep(Math.min(150, Math.max(0, deadline - Date.now())));
  }
  assert.ok(wsUrl, 'no Chrome DevTools Protocol page target found');

  const socket = new WebSocket(wsUrl);
  try {
    await new Promise((resolve, reject) => {
      const finish = error => {
        clearTimeout(timer);
        socket.removeEventListener('open', opened);
        socket.removeEventListener('error', failed);
        socket.removeEventListener('close', closed);
        if (error) reject(error); else resolve();
      };
      const opened = () => finish();
      const failed = () => finish(new Error('authored asset CDP connection failed'));
      const closed = () => finish(new Error('authored asset CDP connection closed before open'));
      const timer = setTimeout(() => finish(new Error('authored asset CDP connection timed out')),
        Math.max(1, deadline - Date.now()));
      socket.addEventListener('open', opened, { once: true });
      socket.addEventListener('error', failed, { once: true });
      socket.addEventListener('close', closed, { once: true });
    });
  } catch (error) {
    try { socket.close(); } catch (_) {}
    throw error;
  }
  return createAuthoredProbeCdpSession(socket);
}

export function createAuthoredProbeCdpSession(socket, {
  requestTimeoutMs = CDP_REQUEST_TIMEOUT_MS,
  now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout,
} = {}) {
  let nextId = 0;
  let stage = 'CDP setup', stageDeadline = null, terminal = null;
  const pending = new Map();
  const listeners = new Set();
  const settle = (id, error, value) => {
    const row = pending.get(id);
    if (!row) return;
    pending.delete(id);
    clearTimer(row.timer);
    if (error) row.reject(new Error(`${row.label}: ${error}`));
    else row.resolve(value);
  };
  const dispose = (reason = 'CDP session disposed') => {
    if (terminal) return;
    terminal = reason;
    for (const id of pending.keys()) settle(id, reason);
    listeners.clear();
    socket.removeEventListener('message', message);
    socket.removeEventListener('close', closed);
    socket.removeEventListener('error', failed);
  };
  const message = event => {
    let msg;
    try { msg = JSON.parse(typeof event.data === 'string' ? event.data : event.data.toString()); }
    catch (error) { dispose(`invalid CDP response: ${error.message}`); return; }
    if (msg.id && pending.has(msg.id)) {
      settle(msg.id, msg.error ? msg.error.message || JSON.stringify(msg.error) : null, msg.result || {});
    }
    for (const listener of listeners) listener(msg);
  };
  const closed = event => dispose(`CDP socket closed${event.code ? ` (${event.code})` : ''}`);
  const failed = () => dispose('CDP socket error');
  socket.addEventListener('message', message);
  socket.addEventListener('close', closed);
  socket.addEventListener('error', failed);

  return {
    ws: socket,
    get stage() { return stage; },
    setStage(label, timeoutMs) {
      stage = label;
      stageDeadline = Number.isFinite(timeoutMs) ? now() + timeoutMs : null;
    },
    setStageLabel(label) {
      stage = label;
    },
    dispose,
    onMessage(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    send(method, params = {}) {
      const label = `[authored-assets] ${stage} / ${method}`;
      if (terminal) return Promise.reject(new Error(`${label}: ${terminal}`));
      const timeoutMs = Math.min(requestTimeoutMs,
        stageDeadline === null ? requestTimeoutMs : Math.max(0, stageDeadline - now()));
      if (timeoutMs <= 0) return Promise.reject(new Error(`${label}: stage deadline expired`));
      return new Promise((resolve, reject) => {
        const id = ++nextId;
        const timer = setTimer(() => settle(id, `no CDP reply within ${timeoutMs} ms`), timeoutMs);
        pending.set(id, { resolve, reject, timer, label });
        try { socket.send(JSON.stringify({ id, method, params })); }
        catch (error) { settle(id, `CDP send failed: ${error.message}`); }
      });
    },
  };
}

function withDebugFlight(url) {
  const u = new URL(url);
  u.searchParams.set('debug', 'flight');
  return String(u);
}

async function closeWebSocket(socket) {
  if (!socket) return;
  try {
    if (socket.readyState === WebSocket.CLOSED || socket.readyState === WebSocket.CLOSING) return;
    await new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timeout);
        socket.removeEventListener('close', finish);
        resolve();
      };
      const timeout = setTimeout(finish, 1000);
      socket.addEventListener('close', finish, { once: true });
      try { socket.close(); } catch (_) { finish(); }
    });
  } catch (_) {}
}

async function closeOwnedAuthoredProbeRuntime({ ws, chrome, server, debugPort, profileDir }) {
  const failures = [];
  try {
    const versionRes = await fetch(`http://127.0.0.1:${debugPort}/json/version`,
      { signal: AbortSignal.timeout(1000) }).catch(() => null);
    if (versionRes && versionRes.ok) {
      const version = await versionRes.json().catch(() => null);
      if (version && version.webSocketDebuggerUrl) {
        const browserWs = new WebSocket(version.webSocketDebuggerUrl);
        await new Promise((resolve) => {
          const finish = () => {
            clearTimeout(timer);
            browserWs.removeEventListener('open', opened);
            browserWs.removeEventListener('error', finish);
            browserWs.removeEventListener('close', finish);
            resolve();
          };
          const opened = () => {
            try { browserWs.send(JSON.stringify({ id: 999999, method: 'Browser.close' })); }
            catch (_) { finish(); return; }
            clearTimeout(timer);
            timer = setTimeout(finish, 500);
          };
          let timer = setTimeout(finish, 1000);
          browserWs.addEventListener('open', opened, { once: true });
          browserWs.addEventListener('error', finish, { once: true });
          browserWs.addEventListener('close', finish, { once: true });
        });
        try { browserWs.close(); } catch (_) {}
      }
    }
  } catch (_) {}
  await closeWebSocket(ws);
  const chromeProof = await terminateChild(chrome);
  if (process.platform === 'win32' && profileDir) {
    try {
      const base = basename(profileDir);
      spawnSync('powershell.exe', [
        '-NoProfile',
        '-Command',
        `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.Name -like "*chrome*" -and $_.CommandLine -like "*${base}*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`,
      ], { stdio: 'ignore' });
    } catch (_) {}
  }
  let serverProof;
  if (server && server.child) {
    serverProof = await terminateChild(server.child);
  } else {
    serverProof = { started: false, pid: null, exitConfirmed: true };
    try { if (server && server.kill) server.kill(); }
    catch (error) { failures.push(`game server close failed: ${error && error.message || error}`); }
  }

  const ports = [];
  if (Number.isInteger(debugPort)) {
    ports.push({
      name: 'chrome-debug',
      port: debugPort,
      refused: await waitForPortRefusal(debugPort),
    });
  }
  if (Number.isInteger(server && server.port)) {
    ports.push({
      name: 'game-server',
      port: server.port,
      refused: await waitForPortRefusal(server.port),
    });
  }

  let profileDeleted = false;
  try {
    profileDeleted = await removeOwnedChromeProfile(profileDir, chromeProof.started !== true || chromeProof.exitConfirmed === true);
  } catch (error) {
    failures.push(`Chrome profile cleanup failed: ${error && error.message || error}`);
  }
  return {
    chrome: chromeProof,
    server: serverProof,
    ports,
    profile: { path: profileDir, deleted: profileDeleted },
    failures,
  };
}

async function terminateChild(child) {
  if (!child) return { started: false, pid: null, exitConfirmed: true };
  const proof = {
    started: true,
    pid: child.pid || null,
    exitConfirmed: child.exitCode != null || child.signalCode != null,
    exitCode: child.exitCode,
    signalCode: child.signalCode,
  };
  if (proof.exitConfirmed) return proof;
  if (process.platform === 'win32' && child.pid) {
    try {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch (_) {}
    await waitForChildExit(child, 5000);
  } else {
    try { child.kill(); } catch (_) {}
    await waitForChildExit(child, 2500);
    if (child.exitCode == null && child.signalCode == null) {
      try { child.kill('SIGKILL'); } catch (_) {}
      await waitForChildExit(child, 1000);
    }
  }
  let isDead = false;
  if (child.pid) {
    try {
      process.kill(child.pid, 0);
    } catch (e) {
      if (e && e.code === 'ESRCH') isDead = true;
    }
  }
  proof.exitConfirmed = child.exitCode != null || child.signalCode != null || isDead;
  proof.exitCode = child.exitCode ?? (isDead ? 0 : null);
  proof.signalCode = child.signalCode;
  return proof;
}

async function waitForChildExit(child, timeoutMs) {
  if (!child || child.exitCode != null || child.signalCode != null) return;
  await Promise.race([
    new Promise((resolve) => child.once('exit', resolve)),
    sleep(timeoutMs),
  ]);
}

async function waitForPortRefusal(port, timeoutMs = 3000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await probePortRefusalOnce(port)) return true;
    await sleep(75);
  }
  return probePortRefusalOnce(port);
}

export function probePortRefusalOnce(port, options = {}) {
  const host = options.host || '127.0.0.1';
  const timeoutMs = Number.isFinite(options.timeoutMs) ? Math.max(1, options.timeoutMs) : 500;
  return new Promise((resolvePort) => {
    const socket = createConnection({ host, port });
    let settled = false;
    const finish = (refused) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolvePort(refused);
    };
    socket.once('connect', () => finish(false));
    socket.once('error', (error) => finish(error && error.code === 'ECONNREFUSED'));
    socket.setTimeout(timeoutMs, () => finish(false));
  });
}

async function removeOwnedChromeProfile(profileDir, processExited) {
  if (!profileDir) return true;
  const target = resolve(profileDir);
  const tempRoot = resolve(tmpdir());
  const pathWithinTemp = relative(tempRoot, target);
  const owned = pathWithinTemp
    && !pathWithinTemp.startsWith('..')
    && !isAbsolute(pathWithinTemp)
    && basename(target).startsWith(CHROME_PROFILE_PREFIX);
  assert.equal(owned, true, `refusing to remove non-owned Chrome profile path: ${target}`);
  if (!processExited) return false;
  for (let attempt = 0; attempt < 25; attempt++) {
    try {
      rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      if (!existsSync(target)) return true;
    } catch (_) {}
    if (process.platform === 'win32') {
      try {
        spawnSync('cmd.exe', ['/c', 'rd', '/s', '/q', `"${target}"`], { stdio: 'ignore' });
        if (!existsSync(target)) return true;
        spawnSync('powershell.exe', [
          '-NoProfile',
          '-Command',
          `Remove-Item -Recurse -Force -LiteralPath "${target}"`,
        ], { stdio: 'ignore' });
        if (!existsSync(target)) return true;
      } catch (_) {}
    }
    await sleep(500);
  }
  return !existsSync(target);
}

function summarizeShip(ship) {
  return {
    id: ship.id,
    defId: ship.defId,
    scenarioActorId: ship.scenarioActorId,
    presented: ship.presented,
    state: ship.state,
    requiredSlotMode: ship.requiredSlotMode,
    slots: ship.slots,
    wholeShipBodyUrls: ship.wholeShipBodyUrls,
    fallbackParts: ship.fallbackParts,
    partObjectCount: ship.partObjectCount,
    instanceProxyCount: ship.instanceProxyCount,
    packageInstancePoolKeys: ship.packageInstancePoolKeys,
    packageSubmittedPoolKeys: ship.packageSubmittedPoolKeys,
    packagePoolSubmissions: ship.packagePoolSubmissions,
    packagePoolTextureResidency: ship.packagePoolTextureResidency,
    staticBatchCount: ship.staticBatchCount,
    authoredBodyProof: ship.authoredBodyProof,
  };
}

function compactStartupFailure(report, startupTrace, cause, pageIssues) {
  const loader = report && report.loaderDiagnostics || {};
  return {
    cause: cause && cause.message ? cause.message : String(cause),
    mode: report && report.mode || null,
    tick: report && report.tick || 0,
    shipCount: report && report.shipCount || 0,
    presentedShipCount: report && report.presentedShipCount || 0,
    authoredShipCount: report && report.authoredShipCount || 0,
    player: report && report.player ? summarizeShip(report.player) : null,
    nonAuthoredShips: report && Array.isArray(report.ships)
      ? report.ships.filter((ship) => ship.presented && ship.state !== 'authored').map(summarizeShip)
      : [],
    pendingInvisibleAdmissions: report && Array.isArray(report.ships)
      ? report.ships.filter((ship) => !ship.presented).map(summarizeShip)
      : [],
    loaderDiagnostics: {
      available: loader.available,
      release: loader.release,
      partRoot: loader.partRoot,
      declaredCount: loader.declaredCount,
      loadedCount: loader.loadedCount,
      failureCount: loader.failureCount,
      wholeShipFailureCount: loader.wholeShipFailureCount,
      failures: Array.isArray(loader.failures) ? loader.failures.slice(0, 6) : [],
      error: loader.error,
    },
    startupTrace: Array.isArray(startupTrace) ? startupTrace.slice(-12) : [],
    liveReadiness: report && report.liveReadiness,
    gateDiagnostics: report && report.gateDiagnostics,
    criticalStations: report && Array.isArray(report.criticalStations) ? report.criticalStations : [],
    authoredUpgradeDiagnostics: report && report.authoredUpgradeDiagnostics || null,
    pageIssues: {
      errors: pageIssues && typeof pageIssues.errorIssues === 'function' ? pageIssues.errorIssues() : [],
      warnings: pageIssues && typeof pageIssues.warningIssues === 'function' ? pageIssues.warningIssues() : [],
    },
    reportError: report && report.error || undefined,
  };
}

function readPositiveIntArg(name, fallback) {
  const direct = process.argv.find((arg) => arg.startsWith(`${name}=`));
  if (!direct) return fallback;
  const value = Number.parseInt(direct.slice(name.length + 1), 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
