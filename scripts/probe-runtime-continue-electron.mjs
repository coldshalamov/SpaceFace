import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { closeOwnedElectronRuntime, createElectronCanonicalUrlTracker, createElectronProcessMonitor } from './lib/alphaLiveBaselineElectronContracts.mjs';
import { flightReadyInPage } from './lib/alphaLiveBaselineRoute.mjs';
import { assertIsolatedElectronRootUrl, createIsolatedElectronLaunch } from './lib/electronTestIsolation.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { consumePageConditionValue, installCspSafePlaywrightPolling, installFrameKeepalive } from './lib/playwrightCspPolling.mjs';
import {
  awaitElectronInitialCanonicalLoad, cleanupIsolatedElectronProfile, launchIsolatedElectronApplication,
  provisionPerformanceAttributionElectronRuntime,
} from './lib/releaseSoakProbe.mjs';
import { dismissCinematicIntro, installFirstLightPromptHandler } from './player-truth/routes.mjs';
import { fnv1a } from '../src/save/checksum.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { RUNTIME_WORKERS } from '../src/render/runtimeWorkers.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixturePath = 'test/fixtures/saves/continue-v17-tether.json';
const exactFixtureBytes = await readFile(path.join(root, fixturePath), 'utf8');
const fixture = JSON.parse(exactFixtureBytes);
assert.equal(fixture.checksum, fnv1a(JSON.stringify(fixture.data)), 'fixture checksum');
// The worker-picture render route was deleted (doc 23 R20). These flags drove it.
{
  const removed = ['--worker-presentation', '--worker-memory-infra', '--worker-heap-usage', '--picture-worker-fault', '--packet-handback']
    .filter(flag => process.argv.includes(flag));
  if (removed.length) throw new Error(`${removed.join(', ')}: the worker-picture route no longer exists`);
}
const exercisePictureWorkerFault = () => { throw new Error('The worker-picture route no longer exists'); };
const preparedImpact = process.argv.includes('--prepared-impact');
const forceLocal = process.argv.includes('--local');
const exerciseWorkerFault = process.argv.includes('--worker-fault');
const preparedBeam = process.argv.includes('--prepared-beam');
const workerPicture = process.argv.includes('--worker-presentation');
const memoryInfra = process.argv.includes('--worker-memory-infra');
const workerHeapUsage = process.argv.includes('--worker-heap-usage');
const pictureFault = process.argv.includes('--picture-worker-fault');
const packetHandback = process.argv.includes('--packet-handback');
assert(!packetHandback || (pictureFault && !memoryInfra), '--packet-handback requires --picture-worker-fault without allocator tracing');
const nativeHiddenWindow = process.env.SPACEFACE_EVIDENCE_HIDE_WINDOW === '1'
  && process.env.SPACEFACE_EVIDENCE_NATIVE_HIDDEN_WINDOW === '1';
assert(!memoryInfra || workerPicture, '--worker-memory-infra requires --worker-presentation');
assert(!workerHeapUsage || workerPicture, '--worker-heap-usage requires --worker-presentation');
assert(!pictureFault || (workerPicture && !process.argv.includes('--exercise-line')),
  '--picture-worker-fault requires --worker-presentation and its own Line witness');
assert(!pictureFault || (process.env.SPACEFACE_EVIDENCE_HIDE_WINDOW === '1' && !nativeHiddenWindow),
  '--picture-worker-fault requires the isolated offscreen window');
assert([preparedImpact, preparedBeam, forceLocal, exerciseWorkerFault].filter(Boolean).length <= 1,
  'select one prepared beam, prepared impact, local or original-save fault case per run');
if (workerPicture) {
  assert(!preparedImpact && !preparedBeam && !forceLocal && !exerciseWorkerFault,
    'Worker picture probe uses the original immutable save');
  assert(process.env.SPACEFACE_BASELINE_SOURCE_MANIFEST,
    'Worker picture probe requires an isolated source overlay which selects Adventure worker presentation');
}
const { buildSlotList, fits, makeShipEntitySpec, outfitBudgetForFittings } = preparedImpact || preparedBeam
  ? await import('../src/systems/ships.js') : {};
const { adventureXpForLevel, normalizeAdventurePilot } = preparedImpact ? await import('../src/data/pilotAdventure.js') : {};
const { getPilotCard, isPilotCardEligible, PILOT_NODES } = preparedImpact ? await import('../src/data/pilotTree.js') : {};
const { SHIPS } = preparedBeam ? await import('../src/data/ships.js') : {};
const { WEAPONS } = preparedBeam ? await import('../src/data/weapons.js') : {};
const { opticBeamHit, OPTIC_RAY_RADIUS } = preparedBeam ? await import('../src/combat/opticField.js') : {};
const impactPlan = preparedImpact ? prepareImpactFixture(fixture) : null;
const beamPlan = preparedBeam ? prepareBeamFixture(fixture) : null;
const fixtureBytes = impactPlan || beamPlan ? JSON.stringify(fixture) : exactFixtureBytes;
// Let the migration module graph leave the job before the native renderer starts.
const fixturePreflight = spawnSync(process.execPath, [
  fileURLToPath(new URL('./lib/continueFixtureExpectation.mjs', import.meta.url)),
], { input: fixtureBytes, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024, timeout: 15_000 });
if (fixturePreflight.error) throw fixturePreflight.error;
assert.equal(fixturePreflight.status, 0, fixturePreflight.stderr || 'Continue fixture expectation failed');
const { expected, migrations, targetVelocity } = JSON.parse(fixturePreflight.stdout);
const { attachmentId } = expected.line;

const slot = '1';
const evidence = {
  schema: 'spaceface.runtimeContinueElectron.v1',
  fixture: { path: fixturePath, version: fixture.version, slot, envelopeSlot: fixture.slot, migrations,
    sha256: createHash('sha256').update(fixtureBytes).digest('hex') },
  setup: impactPlan || beamPlan
    ? 'Prepared scalar-continuation variant in isolated Electron profile localStorage. Shared installed player store unmounted.'
    : 'Exact fixture bytes in the isolated Electron profile localStorage. Shared installed player store unmounted.',
  impactPlan, beamPlan, workerPicture,
  expected, stage: 'fixture', pass: false, recentErrors: [], samples: [],
};

if (process.argv.includes('--check-fixture')) {
  const { restorePrepareSaveJsonAsync } = await import('../src/save/saveWorker.js');
  const prepared = await restorePrepareSaveJsonAsync(fixtureBytes, CURRENT_VERSION);
  assert.equal(prepared.ok, true, JSON.stringify(prepared));
  assert.equal(prepared.version, fixture.version);
  if (impactPlan) {
    const { data } = prepared.env;
    assert.equal(data.physics, null, 'changed entity rows cannot reuse the original solver bytes');
    const catchRow = data.entities.persistent.find(row => row.data?.fixtureMarker === impactPlan.marker);
    assert.equal(catchRow.data.defId, impactPlan.defId);
    assert.deepEqual(catchRow.pos, impactPlan.catchPos);
    assert.deepEqual(targetVelocity, impactPlan.launchVel);
    const crate = data.entities.persistent.find(row => row.data.fixtureMarker === expected.line.targetMarker);
    evidence.nativeGeometryCheck = await checkNativeImpactGeometry(crate, catchRow, data.entities.player, data.entities.tick);
  }
  if (beamPlan) {
    const { data } = prepared.env;
    assert.equal(data.physics, null);
    assert.equal(data.player.ownedShips[data.player.activeShipIndex].fittings[beamPlan.slotIndex], beamPlan.weaponId);
    assert.equal(data.entities.player.data.defId, beamPlan.defId);
    assert(data.entities.player.data.weapons.some(w => w.defId === beamPlan.weaponId));
    const target = data.entities.persistent.find(row => row.data?.fixtureMarker === beamPlan.marker);
    assert.deepEqual(target.pos, beamPlan.targetPos);
    assert.equal(target.physicsBody.dynamic, false);
    const { createSg02DynamicBodyOwner } = await import('../src/core/sg02DynamicBodyOwner.js');
    const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
    try {
      owner.syncFromEntities([target]);
      const record = owner.records.get(target.id);
      assert(record && !record.spec.dynamic, 'the prepared stone binds a fixed native collider');
      assert.equal(record.collider.shape.radius, beamPlan.radius);
      const from = data.entities.player.pos;
      const hit = opticBeamHit({ from, to: { x: from.x + beamPlan.maxRange, z: from.z } }, target);
      assert(hit && hit.t > 0 && hit.t < 0.8, 'the production sweep clips this axis ray');
      evidence.nativeGeometryCheck = { radius: record.collider.shape.radius, expectedXAxisEndpoint: hit.pos };
    } finally {
      owner.dispose();
    }
  }
  console.log(JSON.stringify(evidence, null, 2));
} else {
  await verify();
}

function prepareBeamFixture(envelope) {
  const { data } = envelope;
  const saved = data.entities.player;
  const defId = 'ship_hornet';
  const weaponId = 'wpn_beam_laser_m';
  const hull = SHIPS.find(row => row.id === defId);
  const weapon = WEAPONS.find(row => row.id === weaponId);
  const slots = buildSlotList(hull);
  const slot = slots.find(row => row.facing !== 'turret' && fits(row, weapon));
  assert(slot && weapon.continuous);
  const fittings = slots.map(row => row.index === slot.index ? weaponId : null);
  assert(outfitBudgetForFittings(hull, fittings).fits, 'the beam must fit the Hornet budget');
  const owned = data.player.ownedShips[data.player.activeShipIndex];
  data.player.ownedShips[data.player.activeShipIndex] = { defId, fittings, livingHull: owned.livingHull };
  data.player.researchedNodes = [...new Set([...data.player.researchedNodes, hull.requiresTech, weapon.requiresTech])];
  const pos = { x: saved.pos.x - 1600, z: saved.pos.z - 1900 };
  const ship = makeShipEntitySpec(defId, {
    fittings, pos, rot: 0, isPlayer: true, team: saved.team, factionId: saved.factionId,
    livingHull: owned.livingHull, legacyWeaponFallback: false,
  });
  data.entities.player = { ...saved, ...ship, data: { ...saved.data, ...ship.data } };
  delete data.entities.player.physicsBody;
  const line = data.combat.attachments.byId[data.player.tether.attachmentId];
  const crate = data.entities.persistent.find(row => String(row.id) === line.targetRef.saveId);
  crate.pos = { x: crate.pos.x - 1600, z: crate.pos.z - 1900 };
  const marker = 'continue-beam-occluder';
  const targetPos = { x: pos.x + 120, z: pos.z };
  const radius = 34;
  data.entities.persistent.push({
    id: data.entities.nextEntityId++, type: 'asteroid', alive: true, collides: true, team: null,
    pos: targetPos, vel: { x: 0, z: 0 }, radius, mass: 900, rot: 0,
    flags: { persistent: true }, data: { fixtureMarker: marker, name: 'Beam Check Rock', opticMaterial: 'stone' },
    physicsBody: { schemaVersion: 1, dynamic: false, shape: 'ball', radius, mass: 900, inertiaY: 10000 },
  });
  data.settings.controls.flightMode = 'newtonian';
  data.physics = null;
  envelope.checksum = fnv1a(JSON.stringify(data));
  return { defId, weaponId, slotIndex: slot.index, maxRange: weapon.range, marker, targetPos, radius };
}

function prepareImpactFixture(envelope) {
  const { data } = envelope;
  const player = data.entities.player;
  const line = data.combat.attachments.byId[data.player.tether.attachmentId];
  const crate = data.entities.persistent.find(row => String(row.id) === line.targetRef.saveId);
  const launchVel = { x: 92, z: 0 };
  // The origin lane hit live terrain before the intended catcher. Translate the pair into
  // the southern Helios interior, outside the authored fields, station and gate approaches.
  const offset = { x: -1600, z: -1900 };
  for (const body of [player, crate]) {
    body.pos = { ...body.pos, x: body.pos.x + offset.x, z: body.pos.z + offset.z };
  }
  const catchPos = { x: crate.pos.x + 145, z: crate.pos.z };
  const marker = 'continue-impact-atlas';
  const defId = 'ship_atlas';
  const catchBody = makeShipEntitySpec(defId, {
    team: 1, factionId: 'faction_pirates', pos: catchPos, legacyWeaponFallback: false,
  });
  const id = data.entities.nextEntityId++;
  data.entities.persistent.push({
    ...catchBody, id, alive: true, collides: true, vel: { x: 0, z: 0 },
    flags: { persistent: true },
    data: { ...catchBody.data, name: 'Continue Impact Atlas', fixtureMarker: marker },
  });
  player.vel = { ...launchVel };
  crate.vel = { ...launchVel };
  // A legally reachable Wrecking Ball loadout makes the public throw own the
  // native contact receipt, including when the player is not either collider.
  const pilot = normalizeAdventurePilot({ xp: adventureXpForLevel(10) });
  for (const branch of ['bruiser', 'rigger']) {
    for (const card of PILOT_NODES.filter(card => card.branch === branch).slice(0, 4)) {
      assert(isPilotCardEligible(card, pilot, 'adventure'), card.id);
      pilot.nodes.push(card.id);
      pilot.points[branch] = (pilot.points[branch] ?? 0) + 1;
    }
  }
  const evolution = getPilotCard('evolution_wrecking_ball');
  assert(isPilotCardEligible(evolution, pilot, 'adventure'));
  pilot.nodes.push(evolution.id);
  data.player.pilot = normalizeAdventurePilot(pilot);
  data.settings.controls.flightMode = 'newtonian';
  data.physics = null;
  envelope.checksum = fnv1a(JSON.stringify(data));
  return {
    marker, defId, saveId: id, catchPos, cratePos: crate.pos, launchVel,
    pilotEvolution: evolution.id,
    geometryBasis: 'Bodies resume from the saved tick with parallel +X velocities. Idle Atlas is ahead of the crate, one Line length to the side of the pilot lane.',
  };
}

async function checkNativeImpactGeometry(crate, catchBody, pilotBody, savedTick) {
  const { createSg02DynamicBodyOwner } = await import('../src/core/sg02DynamicBodyOwner.js');
  const owner = await createSg02DynamicBodyOwner({ captureContactImpacts: true, publishTelemetry: false });
  try {
    const payload = structuredClone(crate);
    const catcher = structuredClone(catchBody);
    payload.occupantGeneration = 1;
    catcher.occupantGeneration = 2;
    const pilot = structuredClone(pilotBody);
    pilot.occupantGeneration = 3;
    // Start from the actual migrated rows. Parallel saved velocities keep the
    // Line slack; this isolated check measures body clearance and native contact
    // without streamed Helios scenery or gameplay release/provenance.
    owner.syncFromEntities([payload, catcher, pilot]);
    const catcherContact = (impact, body) => (impact.aId === catcher.id && impact.bId === body.id)
      || (impact.bId === catcher.id && impact.aId === body.id);
    const releaseAllowanceTicks = 20;
    let contact;
    for (let step = 1; step <= 120; step++) {
      const tick = savedTick + step;
      owner.step(1 / 60, tick);
      for (const impact of owner.drainContactImpacts()) {
        assert(!catcherContact(impact, pilot), 'Atlas must clear the pilot coast lane');
        if (!contact && catcherContact(impact, payload)) {
          assert(step > releaseAllowanceTicks, 'Atlas must clear the crate through the first 20 ticks');
          assert(impact.preSolveClosingSpeed > 25, 'Atlas contact must carry damaging momentum');
          contact = { tick, secondsFromSave: step / 60, preSolveClosingSpeed: impact.preSolveClosingSpeed };
        }
      }
    }
    assert(contact && contact.secondsFromSave >= 1, 'Atlas must intercept the saved corridor one to two seconds after restore');
    return { releaseAllowanceTicks, ...contact };
  } finally {
    owner.dispose();
  }
}

async function verify() {
  const output = path.join(root, '.devshots', 'runtime-continue-electron', new Date().toISOString().replace(/[:.]/g, '-'));
  await mkdir(output, { recursive: true });
  const reportPath = path.join(output, 'report.json');
  const partialReportPath = path.join(output, 'report.json.next');
  let reportWrites = Promise.resolve();
  function publishReport() {
    const snapshot = `${JSON.stringify(evidence, null, 2)}\n`;
    reportWrites = reportWrites.catch(() => {}).then(async () => {
      await writeFile(partialReportPath, snapshot);
      await rename(partialReportPath, reportPath);
    });
    return reportWrites;
  }
  let rendererCrash;
  let memoryTrace;
  let memoryCompletion;
  const memoryLabels = new Set();
  const expectedMemoryLabels = pictureFault
    ? ['before-picture-fault', 'window-rebuild-settled', 'first-covered-window-submission']
    : ['window-gpu-park', 'first-exact-worker-mount'];
  async function startMemoryTrace() {
    evidence.memoryInfra = { status: 'recording', checkpoints: [] };
    try { memoryTrace = await startIsolatedElectronMemoryTrace(isolatedLaunch.userDataDir); }
    catch (error) {
      evidence.memoryInfra.status = 'unavailable';
      evidence.memoryInfra.reason = String(error?.message ?? error);
    }
  }
  async function captureMemoryCheckpoint(label) {
    if (!memoryTrace || memoryLabels.has(label)) return;
    memoryLabels.add(label);
    const sample = await memoryTrace.checkpoint(label);
    evidence.memoryInfra.checkpoints.push(sample);
    await publishReport();
  }
  function finishMemoryTrace() {
    if (!memoryTrace) return;
    return memoryCompletion ??= (async () => {
      try {
        const { events, ...summary } = await memoryTrace.finish();
        Object.assign(evidence.memoryInfra, summary);
        if (summary.status === 'complete' && expectedMemoryLabels.some(
          label => !summary.checkpoints.some(sample => sample.label === label),
        )) {
          evidence.memoryInfra.status = 'partial';
          evidence.memoryInfra.reason = 'The probe did not observe all requested memory checkpoints';
        }
        if (events.length) {
          const file = 'worker-memory-infra.json';
          await writeFile(path.join(output, file), JSON.stringify({ traceEvents: events }));
          evidence.memoryInfra.file = file;
        }
      } catch (error) {
        evidence.memoryInfra.status = 'unavailable';
        evidence.memoryInfra.reason = String(error?.message ?? error);
      }
      await publishReport();
    })();
  }
  const sampledProcessRoles = new Set();
  async function sampleProcessRoles(stage) {
    if (process.env.SF_LOCK_MEMORY_SAMPLES !== '1' || sampledProcessRoles.has(stage)) return false;
    sampledProcessRoles.add(stage);
    let timer;
    try {
      const sample = await Promise.race([
        electronApp.evaluate(({ app }) => ({
          at: new Date().toISOString(),
          semiSpaceFlags: app.commandLine.getSwitchValue('js-flags').match(/--(?:min|max)-semi-space-size=\d+/g) ?? [],
          rows: [{ pid: process.pid, type: 'Browser' },
            ...app.getAppMetrics().filter(row => row.pid !== process.pid).slice(0, 31)
              .map(({ pid, type }) => ({ pid, type }))],
        })),
        new Promise(resolve => { timer = setTimeout(() => resolve(null), 750); }),
      ]);
      (evidence.nativeProcessRoles ??= []).push({ stage, ...(sample ?? { timedOut: true }) });
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
  function onRendererCrash() {
    evidence.rendererCrash = { at: new Date().toISOString(), stage: evidence.stage, source: 'playwright-page-crash' };
    rendererCrash.reject(new Error(`Electron renderer crashed during ${evidence.rendererCrash.stage}`));
  }
  async function attachRendererCrashCause(userDataDir, pid) {
    const directory = path.join(userDataDir, 'crashes', 'reports');
    const entries = (await readdir(directory).catch(() => []))
      .filter(name => /^report-.*\.json$/.test(name)).sort().reverse().slice(0, 8);
    for (const name of entries) {
      try {
        const native = JSON.parse(await readFile(path.join(directory, name), 'utf8'));
        if (native.pid !== pid || native.event?.processType !== 'renderer') continue;
        evidence.rendererCrash.native = { at: native.writtenAt, ...native.event };
        return;
      } catch { /* Crash evidence can be absent or incomplete. */ }
    }
  }
  const checkpoint = async stage => {
    if (evidence.rendererCrash) throw new Error('Electron renderer is gone');
    evidence.stage = stage;
    // game-lock can terminate the app and the probe together under host or timeout pressure.
    await writeFile(path.join(output, 'progress.json'), JSON.stringify({ stage, at: new Date().toISOString(),
      route: evidence.route, nativeWindow: evidence.nativeWindow, workerPicture,
      nativeProcessRoles: evidence.nativeProcessRoles }, null, 2));
  };
  const timeoutArg = process.argv.find(arg => arg.startsWith('--flight-timeout-ms='));
  const flightTimeoutMs = timeoutArg ? Number(timeoutArg.split('=')[1]) : 240_000;
  let isolatedLaunch, electronApp, childProcess, processMonitor, page, rootUrl, canonicalUrlTracker, nativeWindow;
  const captureFrame = async name => {
    const file = path.join(output, name);
    if (!nativeHiddenWindow) {
      await page.screenshot({ path: file, timeout: 10_000 });
      return;
    }
    let timer;
    try {
      const png = await Promise.race([
        nativeWindow.evaluate(async window => {
          const image = await window.webContents.capturePage(undefined, { stayHidden: true });
          if (window.isVisible() || window.isFocused()) throw new Error('Screenshot changed hidden window state');
          if (image.isEmpty()) throw new Error('Hidden compositor produced no picture');
          return image.toPNG().toString('base64');
        }),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Hidden compositor screenshot did not finish')), 6000); }),
      ]);
      await writeFile(file, Buffer.from(png, 'base64'));
    } finally {
      clearTimeout(timer);
    }
  };
  const captureProof = async name => {
    try {
      await captureFrame(name);
      return true;
    } catch (error) {
      if (!nativeHiddenWindow) throw error;
      (evidence.nativeCaptureErrors ??= []).push({ name, error: String(error.message || error) });
      return false;
    }
  };
  try {
    assert(Number.isSafeInteger(flightTimeoutMs) && flightTimeoutMs > 0);
    await checkpoint('electron-launch');
    provisionPerformanceAttributionElectronRuntime(root);
    const { _electron: electron } = await loadPlaywright({ disposableScratch: true });
    isolatedLaunch = createIsolatedElectronLaunch({ root, taskId: 'runtime-continue', timeout: 240_000 });
    electronApp = await launchIsolatedElectronApplication(electron, isolatedLaunch);
    childProcess = electronApp.process();
    processMonitor = createElectronProcessMonitor({ electronApp, childProcess });
    await checkpoint('electron-first-window');
    page = await electronApp.firstWindow({ timeout: 90_000 });
    rendererCrash = Promise.withResolvers();
    page.once('crash', onRendererCrash);
    const run = async () => {
      if (process.env.SPACEFACE_EVIDENCE_HIDE_WINDOW === '1') {
        nativeWindow = await electronApp.browserWindow(page);
        evidence.nativeWindow = await nativeWindow.evaluate(window => ({ visible: window.isVisible(),
          focused: window.isFocused(), offscreen: window.webContents.isOffscreen(),
          painting: window.webContents.isPainting() }));
        assert(!evidence.nativeWindow.visible && !evidence.nativeWindow.focused,
          'The isolated background probe must keep the window invisible and unfocused');
        assert.equal(evidence.nativeWindow.offscreen, process.env.SPACEFACE_EVIDENCE_NATIVE_HIDDEN_WINDOW !== '1',
          'The isolated probe must use the requested surface type');
      }
      await sampleProcessRoles('canonical-title-load');
      await checkpoint('canonical-title-load');
      page.on('pageerror', error => rememberError('page', error.message));
      page.on('console', message => {
        if (message.type() === 'error' && !/404/.test(message.text())) rememberError('console', message.text());
      });
      canonicalUrlTracker = createElectronCanonicalUrlTracker(page, {
        bootstrapTimeoutMs: 90_000, allowAnyLoopbackPort: true,
      });
      rootUrl = assertIsolatedElectronRootUrl(await canonicalUrlTracker.waitForCanonicalRoot(90_000));
      evidence.route = rootUrl;
      await awaitElectronInitialCanonicalLoad(page, electronApp, rootUrl);
      installCspSafePlaywrightPolling(page);
      await installFrameKeepalive(page);

      await checkpoint('seed-isolated-title-store');
      const seedTitleStore = ({ origin, key, bytes, meta }) => {
        if (location.origin !== origin || sessionStorage.getItem('sf.runtimeContinueProbeSeeded')) return;
        localStorage.setItem(`sf.save.${key}`, bytes);
        localStorage.setItem('sf.save.index', JSON.stringify({ [key]: meta }));
        localStorage.setItem('sf.settings.profile.v1', JSON.stringify({
          version: 1,
          updatedAt: meta.savedAt,
          settings: { accessibility: { motionPreference: 'system', firstLightOffered: true, firstLightChoice: 'kept' } },
        }));
        sessionStorage.setItem('sf.runtimeContinueProbeSeeded', '1');
      };
      const titleSeed = {
        origin: new URL(rootUrl).origin, key: slot, bytes: fixtureBytes,
        meta: { slot, savedAt: fixture.savedAt, playtimeS: fixture.playtimeS, credits: expected.economy.credits,
          shipName: expected.defId, version: fixture.version },
      };
      // Worker presentation already requires the original unmodified fixture.
      // Keep its isolated offscreen title and GPU context through Continue.
      const reuseTitle = workerPicture && process.env.SPACEFACE_EVIDENCE_HIDE_WINDOW === '1';
      if (!reuseTitle) await page.addInitScript(seedTitleStore, titleSeed);
      if (exerciseWorkerFault || forceLocal) {
        await page.addInitScript((rejectAuthority) => {
          window.Worker = new Proxy(window.Worker, {
            construct(Worker, args, target) {
              const authority = new URL(args[0], location.href).pathname.endsWith('/wholeSimBrowserWorker.js');
              if (authority && rejectAuthority) {
                window.__sfContinueConstructorFault = true;
                throw new Error('Continue witness: injected simulation worker constructor failure');
              }
              const worker = Reflect.construct(Worker, args, target);
              if (authority) window.__sfContinueProbeAuthority = worker;
              return worker;
            },
          });
        }, forceLocal);
      }
      if (!reuseTitle) await page.goto(rootUrl, { waitUntil: 'domcontentloaded', timeout: 90_000 });
      await installFirstLightPromptHandler(page);
      await dismissCinematicIntro(page, undefined, { timeout: 90_000 });
      if (reuseTitle) {
        await page.waitForFunction(() => !!window.SF?.bus, null, { timeout: 90_000 });
        await page.evaluate(seedTitleStore, titleSeed);
      }
      assert.equal(await page.evaluate(key => localStorage.getItem(`sf.save.${key}`), slot), fixtureBytes,
        'title storage must contain the selected fixture bytes');
      if (reuseTitle) {
        await page.evaluate(() => window.SF.bus.emit('save:store-synced', { ok: true, durableStore: 'local' }));
      }

      evidence.stage = 'public-continue';
      const menu = page.locator('[data-screen="mainMenu"]');
      const continueButton = menu.getByRole('button', { name: 'Continue', exact: true });
      await continueButton.waitFor({ state: 'visible', timeout: 90_000 });
      await page.waitForFunction(() => !!window.SF?.bus, null, { timeout: 90_000 });
      if (workerPicture) {
        await checkpoint('select-high-quality');
        await menu.getByRole('button', { name: 'Settings', exact: true }).click({ timeout: 10_000 });
        const settings = page.locator('[data-screen="settings"]');
        await settings.getByRole('tab', { name: 'Video', exact: true }).click({ timeout: 10_000 });
        await settings.getByRole('button', { name: 'High quality', exact: true }).click({ timeout: 10_000 });
        await page.keyboard.press('Escape');
        await continueButton.waitFor({ state: 'visible', timeout: 10_000 });
      }
      if (forceLocal) {
        const fallback = await page.evaluate(() => ({ injected: window.__sfContinueConstructorFault === true,
          adapter: window.SF.ctx.simLane }));
        assert.deepEqual(fallback, { injected: true, adapter: 'main' });
        evidence.fallback = fallback;
      }
      await page.evaluate(() => {
        const events = [];
        window.__sfRuntimeContinueEvents = events;
        for (const name of ['game:load', 'save:restoring', 'save:restoreCommitted', 'save:loaded', 'save:error']) {
          window.SF.bus.on(name, payload => {
            if (events.length < 24) events.push({ name, payload: {
              slot: payload?.slot ?? null, reason: payload?.reason ?? null,
              visualGatePending: payload?.visualGatePending ?? null,
              restoredMotion: payload?.restoredMotion ?? null, restoredEconomy: payload?.restoredEconomy ?? null,
            } });
          });
        }
      });
      evidence.before = await readStatus(page);
      if (workerPicture) {
        assert(evidence.before.workerOpeningPreferred, 'isolated source overlay did not select the worker picture route');
        assert(evidence.before.video?.preset === 'high' && evidence.before.video.graph,
          'High quality must enable the render graph for worker presentation');
      }
      evidence.titleStatus = await menu.locator('[data-role="title-status"]').textContent();
      if (impactPlan) await installPreparedImpactObserver(page);
      if (workerHeapUsage) await page.evaluate(() => {
        window.SF.state.render.traceAdventureAssetMemory = true;
        globalThis.__SF_WINDOW_RECOVERY_IBL_DIAG__ = true;
      });
      if (memoryInfra && !pictureFault) {
        await startMemoryTrace();
        await publishReport();
      }
      await checkpoint('continue-click');
      await continueButton.click({ timeout: 30_000 });

      await checkpoint('authored-flight-and-native-advance');
      let firstCommit;
      let undocked = false;
      let lastPictureStage;
      const sampledPreparationHeaps = new Set();
      const deadline = Date.now() + flightTimeoutMs;
      if (impactPlan) {
        evidence.stage = 'prepared-first-playable-release';
        const ready = await page.waitForFunction(() => window.__sfPreparedImpact?.start, null, { timeout: flightTimeoutMs });
        const start = await consumePageConditionValue(ready);
        firstCommit = await readStatus(page);
        evidence.samples.push(firstCommit);
        evidence.stage = 'prepared-public-throw-and-native-impact';
        await exercisePreparedImpact(page, output, firstCommit, start);
      }
      while (!impactPlan && Date.now() < deadline) {
        const current = await readStatus(page);
        evidence.last = current;
        const pictureStage = current.workerPicture?.status?.status;
        const preparation = current.workerPicture?.observation;
        const phase = preparation?.stage === 'picture-preparation' ? preparation.details?.phase : null;
        if (workerHeapUsage && (phase === 'link-display-program' || phase === 'await-first-submission')
            && !sampledPreparationHeaps.has(phase) && pictureStage === 'staging') {
          sampledPreparationHeaps.add(phase);
          const sample = { phase, tick: current.tick };
          (evidence.preSubmitWorkerHeaps ??= []).push(sample);
          try {
            Object.assign(sample, await sampleIsolatedElectronWorkerHeaps(isolatedLaunch.userDataDir, page.url()));
          } catch (error) {
            sample.unavailable = String(error?.message ?? error);
          }
          await publishReport();
        }
        if (memoryTrace && !memoryCompletion) {
          const picture = current.workerPicture;
          if (picture?.gpuHandoffs?.some(handoff => handoff.windowParkedAtMs != null)) {
            if (pictureStage === 'staging' || pictureStage === 'parking-window') {
              await captureMemoryCheckpoint('window-gpu-park');
            }
            const saved = current.continuePicture?.picture;
            if (pictureStage === 'worker' && picture.isOnWorkerCanvas && saved
                && picture.held?.coverageTick === saved.tick && picture.held?.epoch === saved.epoch
                && picture.held?.admissionGeneration === saved.admission
                && picture.held?.playerId === saved.playerId
                && picture.held?.cameraFrame?.playerGeneration === saved.playerGeneration
                && picture.held?.cameraFrame?.sectorId === saved.sectorId
                && picture.held?.cameraFrame?.enterSerial === saved.enterSerial) {
              await captureMemoryCheckpoint('first-exact-worker-mount');
              await finishMemoryTrace();
            }
          }
        }
        const mounted = workerPicture && pictureStage === 'worker'
          && await sampleProcessRoles('worker-mounted');
        const retired = workerPicture && current.workerPicture?.gpuHandoffs?.some(handoff => handoff.workerRetiredAtMs != null)
          && await sampleProcessRoles('worker-retired');
        if (workerPicture && pictureStage && pictureStage !== lastPictureStage) {
          lastPictureStage = pictureStage;
          await publishReport();
        } else if (mounted || retired) {
          await publishReport();
        }
        const error = current.events.find(event => event.name === 'save:error');
        if (current.failure || error) throw new Error(current.failure || `save: ${error.payload.reason}`);
        if (current.docked && !undocked) {
          const undock = page.locator('button[data-act="undock"]:visible');
          if (await undock.isVisible()) {
            await undock.click({ timeout: 30_000 });
            undocked = true;
            evidence.undocked = true;
          }
        }
        const presented = workerPicture ? current.workerPicture?.active?.presentationSequence : current.worldSubmitted;
        const firstPresented = workerPicture ? firstCommit?.workerPicture?.active?.presentationSequence
          : firstCommit?.worldSubmitted;
        if (current.mode === 'flight' && current.combat
            && current.combat.epoch > (evidence.before.combat?.epoch ?? 0)
            && current.combat.tick > expected.motion.tick
            && current.line?.attachmentId === attachmentId
            && current.bootVisible === false && presented > 0
            && (!workerPicture || (current.workerPicture.isOnWorkerCanvas && !current.workerPicture.covered
              && current.workerPicture.active.coverageTick > expected.motion.tick))) {
          if (!firstCommit) {
            firstCommit = current;
            evidence.samples.push(current);
            if (workerPicture) await publishReport();
          } else if (current.combat.epoch === firstCommit.combat.epoch
              && current.combat.tick > firstCommit.combat.tick
              && presented > firstPresented
              && JSON.stringify(current.player?.pos) !== JSON.stringify(firstCommit.player?.pos)
              && (workerPicture ? current.workerPicture.active.coverageTick > firstCommit.workerPicture.active.coverageTick
                : await page.evaluate(flightReadyInPage))) {
            evidence.samples.push(current);
            break;
          }
        }
        await delay(100);
      }

      evidence.stage = 'restore-and-line-checks';
      assert.equal(evidence.samples.length, impactPlan ? 1 : 2, 'authored flight did not deliver native-committed samples with the restored Line');
      const active = evidence.samples.at(-1);
      assert.equal(active.continuePicture?.picture?.tick, expected.motion.tick, 'Continue staged the saved native tick');
      assert(active.continuePicture.uncoveredFrame > 0, 'Continue armed after an uncovered restored draw');
      const committed = active.events.find(event => event.name === 'save:restoreCommitted')?.payload;
      const loaded = active.events.find(event => event.name === 'save:loaded')?.payload;
      assert.equal(committed?.slot, slot);
      assert.equal(loaded?.slot, slot);
      assert.deepEqual(committed.restoredMotion, expected.motion);
      assert.deepEqual(loaded.restoredEconomy, expected.economy);
      assert.equal(active.player?.defId, expected.defId);
      assert.equal(active.player?.hull, expected.hull);
      assert.equal(active.line.epoch, active.combat.epoch);
      assert.equal(active.line.sourceId, active.player.id);
      assert.equal(active.line.sourceGeneration, active.player.generation);
      assert.equal(active.line.targetGeneration, active.line.target?.generation);
      assert.equal(active.line.target?.type, expected.line.targetType);
      assert.equal(active.line.target?.marker, expected.line.targetMarker);
      assert(Math.abs(active.line.restLength - expected.line.restLength) < 0.001, 'unexpected restored Line length');
      if (workerPicture) checkWorkerPicture(active);
      if (workerHeapUsage) {
        try {
          evidence.workerHeapUsage = await sampleIsolatedElectronWorkerHeaps(isolatedLaunch.userDataDir, page.url());
        } catch (error) {
          evidence.workerHeapUsage = { unavailable: String(error?.message ?? error) };
        }
        await publishReport();
      }

      if (beamPlan) {
        evidence.stage = 'prepared-public-beam';
        await exercisePreparedBeam(page, output);
      }
      if (!impactPlan && !beamPlan && !pictureFault) {
        evidence.stage = 'flight-screenshot';
        if (await captureProof('flight.png')) evidence.screenshot = 'flight.png';
        if (nativeHiddenWindow) await publishReport();
      }
      if (!impactPlan && !beamPlan && process.argv.includes('--exercise-line')) {
        evidence.stage = 'ordinary-orbit-and-throw';
        await exerciseLine(page, active, captureProof, publishReport);
      }
      if (exerciseWorkerFault) {
        evidence.stage = 'worker-fault-restart-and-continue';
        await restartAfterWorkerFault(page, output);
      }
      if (pictureFault) {
        evidence.stage = 'picture-worker-fault-and-window-recovery';
        evidence.pictureFault = { before: active };
        if (memoryInfra) {
          await startMemoryTrace();
          await captureMemoryCheckpoint('before-picture-fault');
        }
        const observeRecoveryMemory = memoryTrace ? row => {
          if (row.rebuildSucceeded !== true) return;
          void captureMemoryCheckpoint('window-rebuild-settled').catch(() => {});
          if (row.covered && row.worldSubmitted > active.worldSubmitted) {
            void captureMemoryCheckpoint('first-covered-window-submission').catch(() => {});
          }
        } : undefined;
        await exercisePictureWorkerFault(page, output, evidence.pictureFault, publishReport, observeRecoveryMemory, { packetHandback });
        await finishMemoryTrace();
      }
      if (evidence.rendererCrash) return;
      assert(!evidence.nativeCaptureErrors?.length, 'The hidden compositor did not produce all required pictures');
      evidence.pass = true;
      evidence.stage = 'complete';
    };
    await Promise.race([rendererCrash.promise, run()]);
  } catch (error) {
    evidence.error = String(error?.stack ?? error);
    await publishReport();
    await finishMemoryTrace();
    if (evidence.rendererCrash) {
      evidence.pass = false;
      evidence.stage = evidence.rendererCrash.stage;
      await attachRendererCrashCause(isolatedLaunch.userDataDir, childProcess.pid);
      await publishReport();
    } else if (error?.code === 'CONTINUE_STATUS_TIMEOUT' && processMonitor?.snapshot().gpuProcessFailureCount > 0) {
      // This run has already failed native process health and the page cannot answer.
      // Keep the last live receipt and close the job without more renderer work.
      evidence.failureCaptureSkipped = 'gpu-process-failed-with-unresponsive-page';
    } else if (page && !page.isClosed()) {
      try { evidence.last = await readStatus(page); }
      catch (readError) { evidence.readError = String(readError); }
      if (!evidence.nativeCaptureErrors?.length) {
        try {
          await captureFrame('failure.png');
          evidence.screenshot = 'failure.png';
        } catch (shotError) { evidence.screenshotError = String(shotError); }
      }
    }
  } finally {
    page?.off('crash', onRendererCrash);
    await finishMemoryTrace();
    if (electronApp) {
      try {
        if (nativeHiddenWindow) {
          evidence.teardownStartedAt = new Date().toISOString();
          await publishReport();
        }
        evidence.cleanup = await closeOwnedElectronRuntime({
          electronApp, childProcess, processMonitor, page, rootUrl, canonicalUrlTracker,
        });
        if (evidence.rendererCrash && !evidence.rendererCrash.native) {
          await attachRendererCrashCause(isolatedLaunch.userDataDir, childProcess.pid);
        }
        evidence.profileRemoved = cleanupIsolatedElectronProfile(isolatedLaunch, evidence.cleanup);
        if (!evidence.profileRemoved || !evidence.cleanup.pass) evidence.pass = false;
      } catch (error) {
        evidence.cleanupError = String(error);
        evidence.pass = false;
      }
    }
    await publishReport();
  }
  console.log(JSON.stringify({ output, pass: evidence.pass, stage: evidence.stage, error: evidence.error }, null, 2));
  if (!evidence.pass) process.exitCode = 1;
}

async function connectIsolatedElectronCdp(userDataDir) {
  const address = await readFile(path.join(userDataDir, 'DevToolsActivePort'), 'utf8');
  const [port, endpoint] = address.trim().split(/\r?\n/);
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535
      || !/^\/devtools\/browser\/[a-f0-9-]{36}$/i.test(endpoint)) {
    throw new Error('Isolated Electron profile has no valid loopback browser DevTools endpoint');
  }
  const { RawCdpSession } = await import('./lib/rawCdpLifecycleBrowser.mjs');
  return RawCdpSession.connect(`ws://127.0.0.1:${port}${endpoint}`, { timeoutMs: 2_500 });
}

async function sampleIsolatedElectronWorkerHeaps(userDataDir, pageUrl) {
  const origin = new URL(pageUrl).origin;
  const session = await connectIsolatedElectronCdp(userDataDir);
  try {
    const { targetInfos } = await session.send('Target.getTargets');
    const workers = targetInfos.filter(target => target.type === 'worker' && target.url.startsWith(origin + '/'));
    const roles = RUNTIME_WORKERS.filter(worker => worker.id === 'simLane');
    const at = new Date().toISOString();
    const rows = await Promise.all(roles.map(async ({ id, source, output }) => {
      const matching = workers.filter(target => {
        const pathname = new URL(target.url).pathname;
        return pathname === '/' + source || pathname === '/' + output;
      });
      if (matching.length !== 1) return { role: id, targets: matching.length };
      const target = matching[0];
      let sessionId;
      try {
        ({ sessionId } = await session.send('Target.attachToTarget', { targetId: target.targetId, flatten: true }));
        if (!sessionId) throw new Error('Worker CDP session missing');
        return { role: id, url: target.url, ...await session.send('Runtime.getHeapUsage', {}, sessionId) };
      } catch (error) {
        return { role: id, url: target.url, unavailable: String(error?.message ?? error) };
      } finally {
        if (sessionId) await session.send('Target.detachFromTarget', { sessionId }).catch(() => {});
      }
    }));
    return { at, rows };
  } finally {
    await session.close();
  }
}

async function startIsolatedElectronMemoryTrace(userDataDir) {
  const { startAdventureChromeMemoryTrace } = await import('./lib/adventureChromeMemoryTrace.mjs');
  return startAdventureChromeMemoryTrace({
    async newBrowserCDPSession() {
      const session = await connectIsolatedElectronCdp(userDataDir);
      const events = new EventEmitter();
      session.on('event', (method, params) => events.emit(method, params));
      return { once: events.once.bind(events), off: events.off.bind(events),
        send: session.send.bind(session), detach: session.close.bind(session) };
    },
  });
}

async function restartAfterWorkerFault(page, output) {
  const beforeFault = await readStatus(page);
  const stopped = await page.evaluate(() => {
    const worker = window.__sfContinueProbeAuthority;
    if (!worker || window.SF?.ctx?.simLane !== 'worker') return false;
    worker.terminate();
    return true;
  });
  assert.equal(stopped, true, 'probe must terminate the active simulation worker');
  const failure = page.getByRole('alertdialog').filter({ has: page.getByRole('button', { name: 'Restart to main menu' }) });
  await failure.waitFor({ state: 'visible', timeout: 55_000 });
  evidence.authorityFault = { beforeFault, failure: await failure.getAttribute('data-failure-message') };
  await page.screenshot({ path: path.join(output, 'authority-fault.png'), timeout: 10_000 });

  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 90_000 }),
    failure.getByRole('button', { name: 'Restart to main menu' }).click(),
  ]);
  await dismissCinematicIntro(page, undefined, { timeout: 90_000 });
  assert.equal(await page.evaluate(key => localStorage.getItem(`sf.save.${key}`), slot), fixtureBytes);
  await page.locator('[data-screen="mainMenu"]').getByRole('button', { name: 'Continue', exact: true }).click();
  await page.waitForFunction(({ attachmentId, savedTick }) => {
    const sf = window.SF;
    const state = sf?.state;
    const packet = sf?.simLaneDiag?.().combatDrawPackets;
    const line = state?.render?.combatLine?.tether;
    const boot = document.getElementById('boot-overlay');
    const style = boot && getComputedStyle(boot);
    const bootVisible = !!(boot && !boot.hidden && boot.getClientRects().length
      && style.display !== 'none' && style.visibility === 'visible' && Number(style.opacity) > 0.01);
    return sf?.ctx?.simLane === 'worker' && state.mode === 'flight' && state.timeScale > 0
      && state.render.worldSubmittedFrames > 1 && !bootVisible
      && packet?.tick > savedTick && line?.attachmentId === attachmentId && line.worldEpoch === packet.epoch;
  }, { attachmentId, savedTick: expected.motion.tick }, { timeout: 240_000 });
  const resumed = await readStatus(page);
  assert.equal(resumed.player?.defId, expected.defId);
  assert.equal(resumed.line?.target?.marker, expected.line.targetMarker);
  evidence.authorityFault.resumed = resumed;
  await page.screenshot({ path: path.join(output, 'authority-recovered.png'), timeout: 10_000 });
}

async function exercisePreparedBeam(page, output) {
  const aim = await page.evaluate(({ marker, weaponId, maxRange, skinRadius }) => {
    const { state, registry, bus, ctx, THREE } = window.SF;
    const source = state.entities.get(state.playerId);
    const rock = state.entityList.find(entity => entity?.data?.fixtureMarker === marker);
    if (!source || !rock) return null;
    const point = pos => ({ x: pos.x, z: pos.z });
    const observed = [];
    const collect = event => {
      if (event?.ownerId !== source.id || event.ownerGeneration !== source.occupantGeneration
          || event.weaponId !== weaponId || (event.phase !== 'begin' && event.phase !== 'end')) return;
      observed.push({ phase: event.phase, ownerId: event.ownerId, ownerGeneration: event.ownerGeneration,
        beamKey: event.beamKey, beamBurst: event.beamBurst, tick: event.tick,
        to: event.to && point(event.to), observedAt: performance.now() });
    };
    const read = window.__sfReadPreparedBeam = () => {
      const view = state.render.combatBeams;
      const beam = view?.beams.find(row => row.ownerId === source.id
        && row.ownerGeneration === source.occupantGeneration && row.weaponId === weaponId);
      const pool = registry.get('vfx')?._combatBeams;
      const slot = beam && pool?._byKey.get(beam.beamKey);
      const audio = registry.get('audio')?.rt;
      return {
        observed: observed.slice(), target: point(rock.pos), observedAt: performance.now(),
        packet: view?.active && beam ? { ...beam, from: point(beam.from), to: point(beam.to),
          tick: view.tick, sequence: view.sequence } : null,
        slot: slot ? { index: slot.slot, active: slot.active, ownerId: slot.ownerId, ownerGeneration: slot.ownerGeneration,
          beamBurst: slot.beamBurst, packetSequence: slot.packetSequence, packetTick: slot.packetTick,
          to: { x: slot.toX, z: slot.toZ }, startCount: pool.startCount } : null,
        remainingSlots: pool?._entries.filter(entry => entry.active && entry.ownerId === source.id).length ?? null,
        audio: audio?._wantBeam ? { wants: !!audio._wantBeam[source.id], life: audio._wantBeamLife?.[source.id] ?? null,
          playing: !!audio.loops?.['beam_' + source.id] } : null,
      };
    };
    const screen = ctx.helpers.worldToScreen(rock.pos);
    if (!screen?.onScreen || screen.behind || document.elementFromPoint(screen.x, screen.y)?.id !== 'gl-canvas') return null;
    const pool = registry.get('vfx')?._combatBeams;
    if (!pool?.core) throw new Error('Persistent beam draw owner unavailable');
    const subscriptions = [bus.on('combat:fire', collect), bus.on('combat:beamStop', collect)];
    const owner = registry.get('render');
    const { renderer, scene, camera } = state.render;
    const gl = renderer.getContext();
    const canvas = renderer.domElement;
    const originalAfter = pool.core.onAfterRender;
    const originalPresent = state.render.flightFootagePresentHook;
    let pending = null, capturing = false;
    const witness = window.__sfBeamColor = { draws: {}, submissions: {}, last: null, image: null, error: null };
    function afterCore(drawRenderer, drawScene, drawCamera, geometry, material) {
      originalAfter.apply(this, arguments);
      if (capturing || drawRenderer !== renderer || drawScene !== scene || drawCamera !== camera
          || material !== pool.coreMaterial || scene.overrideMaterial || geometry !== pool.core.geometry) return;
      try {
        const reading = read();
        const { packet, slot } = reading;
        if (!packet || !slot?.active || slot.beamBurst !== packet.beamBurst || slot.packetSequence !== packet.sequence
            || slot.packetTick !== packet.tick || slot.ownerId !== packet.ownerId || slot.ownerGeneration !== packet.ownerGeneration
            || slot.to.x !== packet.to.x || slot.to.z !== packet.to.z) return;
        const length = Math.hypot(packet.to.x - packet.from.x, packet.to.z - packet.from.z);
        const skin = Math.hypot(packet.to.x - rock.pos.x, packet.to.z - rock.pos.z);
        const entry = pool._entries[slot.index];
        const age = pool._beamShaderShared.time.value - entry.bornAt;
        witness.last = { tick: packet.tick, burst: packet.beamBurst, length, skin, age, stopping: entry.stopping };
        // The first image needs the fully loaded conduit. A refire is witnessed at its own
        // color draw and can be released immediately, even if the footage hook is replaced.
        if (witness.draws[packet.beamBurst] || entry.stopping || !(length > 0 && length < maxRange * 0.8)
            || Math.abs(skin - skinRadius) >= 1 || (!witness.image && age < 0.14 + 0.0034 * length)) return;
        // Project the actual submitted quad, including the authored muzzle socket and frame-origin transform.
        const buffer = geometry.getAttribute('position');
        const end = (a, b) => {
          const p = new THREE.Vector3().fromBufferAttribute(buffer, 4 * slot.index + a);
          p.add(new THREE.Vector3().fromBufferAttribute(buffer, 4 * slot.index + b)).multiplyScalar(0.5);
          p.applyMatrix4(pool.core.matrixWorld).project(camera);
          return { x: (p.x + 1) * canvas.width / 2, y: (1 - p.y) * canvas.height / 2, ndcZ: p.z };
        };
        const expectedPoint = world => {
          const local = owner._frameMembrane ? owner._frameMembrane.toLocal(world, {}) : world;
          const p = new THREE.Vector3(local.x, entry.y, local.z).project(camera);
          return { x: (p.x + 1) * canvas.width / 2, y: (1 - p.y) * canvas.height / 2, ndcZ: p.z };
        };
        const target = renderer.getRenderTarget();
        pending = { ...reading, length, skin, colorDraw: { age, target: target?.texture?.name || (target ? 'world target' : 'canvas'),
          coreMaterial: material.name, from: end(0, 1), to: end(2, 3), canvas: [canvas.width, canvas.height],
          expectedSegment: { from: expectedPoint(packet.from), to: expectedPoint(packet.to) },
          frameBeforeSubmit: state.render.worldSubmittedFrames, otherActiveBeams: pool.activeCount - 1 } };
        if (witness.image) witness.draws[packet.beamBurst] = pending;
      } catch (error) { witness.error = String(error.stack || error); }
    }
    // This comparison includes the production post chain. Re-render the same scene time with only
    // the beam layers hidden, then restore them and replay once to measure rerender noise.
    function contribution(draw) {
      const { from, to } = draw;
      const dx = to.x - from.x, dy = to.y - from.y, len2 = dx * dx + dy * dy;
      const width = canvas.width, height = canvas.height;
      const x0 = Math.max(0, Math.floor(Math.min(from.x, to.x) - 5));
      const x1 = Math.min(width, Math.ceil(Math.max(from.x, to.x) + 5));
      const y0 = Math.max(0, Math.floor(Math.min(from.y, to.y) - 5));
      const y1 = Math.min(height, Math.ceil(Math.max(from.y, to.y) + 5));
      if (len2 < 4 || x1 <= x0 || y1 <= y0 || [from, to].some(p => Math.abs(p.ndcZ) > 1))
        return { reason: 'beam outside captured viewport or collapsed' };
      const pixels = () => {
        if (renderer.getRenderTarget()) throw new Error('Expected final world canvas');
        const bytes = new Uint8Array((x1 - x0) * (y1 - y0) * 4);
        gl.readPixels(x0, height - y1, x1 - x0, y1 - y0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
        return bytes;
      };
      const route = owner._selectPostRoute();
      const drawScene = () => owner._renderPostRoute(route, scene, camera, owner._bgTime || 0);
      const on = pixels();
      const before = pool.group.visible;
      let off;
      try {
        pool.group.visible = false;
        drawScene();
        off = pixels();
      } finally {
        pool.group.visible = before;
        drawScene();
      }
      const restored = pixels();
      const bins = Array(6).fill(0);
      let sampled = 0, maxDifference = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const rx = x + 0.5 - from.x, ry = y + 0.5 - from.y;
        const t = (rx * dx + ry * dy) / len2;
        if (t < 0.2 || t >= 0.8 || (rx * dy - ry * dx) ** 2 > 25 * len2) continue;
        sampled++;
        const i = 4 * ((y1 - 1 - y) * (x1 - x0) + x - x0);
        let delta = 0;
        for (let c = i; c < i + 3; c++) {
          if (Math.abs(on[c] - restored[c]) <= 3)
            delta = Math.max(delta, Math.min(Math.abs(on[c] - off[c]), Math.abs(restored[c] - off[c])));
        }
        maxDifference = Math.max(maxDifference, delta);
        if (delta >= 8) bins[Math.min(5, Math.floor((t - 0.2) * 10))]++;
      }
      return { route, interiorPixelsTested: sampled, pixelsChangedByEightLevelsByBin: bins, maxDifference,
        segmentContributes: draw.otherActiveBeams === 0 && bins.filter(n => n >= 2).length >= 4 };
    }
    function afterWorld(imageCanvas) {
      originalPresent?.apply(this, arguments);
      const sample = pending;
      pending = null;
      if (!sample || witness.error || witness.submissions[sample.packet.beamBurst]
          || imageCanvas !== canvas || state.render.worldSubmittedFrames !== sample.colorDraw.frameBeforeSubmit + 1) return;
      capturing = true;
      try {
        sample.colorDraw.submittedFrame = state.render.worldSubmittedFrames;
        if (!witness.image) {
          witness.image = canvas.toDataURL('image/png');
          sample.colorDraw.contribution = contribution(sample.colorDraw);
        }
        witness.draws[sample.packet.beamBurst] = sample;
        witness.submissions[sample.packet.beamBurst] = sample.colorDraw.submittedFrame;
      } catch (error) { witness.error = String(error.stack || error); }
      finally { capturing = false; }
    }
    pool.core.onAfterRender = afterCore;
    state.render.flightFootagePresentHook = afterWorld;
    window.__sfEndPreparedBeam = () => {
      if (pool.core.onAfterRender === afterCore) pool.core.onAfterRender = originalAfter;
      if (state.render.flightFootagePresentHook === afterWorld) state.render.flightFootagePresentHook = originalPresent;
      for (const off of subscriptions) if (typeof off === 'function') off();
      delete window.__sfReadPreparedBeam;
      delete window.__sfBeamColor;
      delete window.__sfEndPreparedBeam;
    };
    return { x: screen.x, y: screen.y };
  }, { ...beamPlan, skinRadius: beamPlan.radius + OPTIC_RAY_RADIUS });
  assert(aim, 'the fixed occluder must be directly aimable on the flight canvas');
  await page.mouse.move(aim.x, aim.y);
  const result = evidence.preparedBeam = { aim, bursts: [] };
  let held = false;
  try {
    const hold = result.hold = await page.evaluate(() => window.__SF_LANE_FORCE__?.({ holdRepliesMs: 9000 }));
    assert(hold?.holdRepliesUntilMs, 'compatibility reply hold did not arm');
    for (let attempt = 0; attempt < 2; attempt++) {
      const prior = result.bursts.at(-1)?.packet.beamBurst ?? 0;
      await page.mouse.down({ button: 'left' });
      held = true;
      const active = await page.waitForFunction(prior => {
        const witness = window.__sfBeamColor;
        if (witness.error) throw new Error(witness.error);
        return Object.values(witness.draws).find(sample => sample.packet.beamBurst > prior) || false;
      }, prior, { timeout: 6500 });
      const sample = await consumePageConditionValue(active);
      result.bursts.push(sample);
      if (attempt === 0) {
        assert(sample.observedAt < hold.holdRepliesUntilMs, 'beam packet and mesh waited on the compatibility reply');
        const png = await page.evaluate(() => window.__sfBeamColor.image);
        assert(png?.startsWith('data:image/png;base64,'), 'matched submitted world canvas was not captured');
        await writeFile(path.join(output, 'beam-clipped.png'), Buffer.from(png.split(',')[1], 'base64'));
        evidence.screenshot = result.submittedCanvas = 'beam-clipped.png';
        const { to, expectedSegment } = sample.colorDraw;
        assert(Math.hypot(to.x - expectedSegment.to.x, to.y - expectedSegment.to.y) <= 1,
          'drawn beam endpoint missed the projected authoritative clip point by more than one canvas pixel');
        assert(sample.colorDraw.contribution.segmentContributes, 'beam layers did not contribute a resolved segment to the captured color image');
        await page.evaluate(() => window.__SF_LANE_FORCE__?.({ holdRepliesMs: 0 }));
      } else {
        assert(sample.slot.startCount > result.bursts[0].slot.startCount, 'refire did not visibly ignite a new burst');
      }
      await page.mouse.up({ button: 'left' });
      held = false;
      const ended = await page.waitForFunction(({ beamKey, beamBurst, ownerGeneration }) => {
        const reading = window.__sfReadPreparedBeam();
        const transitions = reading.observed.filter(row => row.beamKey === beamKey
          && row.beamBurst === beamBurst && row.ownerGeneration === ownerGeneration);
        const begin = transitions.find(row => row.phase === 'begin');
        const end = transitions.find(row => row.phase === 'end');
        if (!begin || !end || end.tick <= begin.tick || reading.packet || reading.remainingSlots !== 0
            || (reading.audio && (reading.audio.wants || reading.audio.life != null || reading.audio.playing))) return false;
        return { begin, end, audio: reading.audio, remainingSlots: reading.remainingSlots };
      }, sample.packet, { timeout: 6500 });
      sample.settled = await consumePageConditionValue(ended);
      assert(sample.settled.begin.tick <= sample.packet.tick && sample.packet.tick < sample.settled.end.tick);
    }
  } finally {
    result.lastWitness = await page.evaluate(() => ({
      colorDraw: window.__sfBeamColor?.last, colorError: window.__sfBeamColor?.error,
      drawnBursts: Object.keys(window.__sfBeamColor?.draws || {}),
      submittedFramesByBurst: window.__sfBeamColor?.submissions,
      packetAndSlot: window.__sfReadPreparedBeam?.(),
    })).catch(() => null);
    if (held) await page.mouse.up({ button: 'left' }).catch(() => null);
    await page.evaluate(() => {
      window.__sfEndPreparedBeam?.();
      window.__SF_LANE_FORCE__?.({ holdRepliesMs: 0 });
    }).catch(() => null);
  }
}

async function installPreparedImpactObserver(page) {
  await page.evaluate(async ({ marker, payloadMarker, attachmentId, savedTick, initialEpoch }) => {
    const sf = window.SF;
    const { bus, state } = sf;
    const { contextActionAllowed, inputContextFor } = await import('/src/data/inputContexts.js');
    let participants;
    let catcher;
    const point = value => value && { x: value.x, z: value.z };
    const bodySample = entity => entity && { id: entity.id, generation: entity.occupantGeneration,
      alive: entity.alive, pos: point(entity.pos), vel: point(entity.vel) };
    const receipts = { start: null, throw: null, releaseValidated: null, impact: null, consequence: null, damage: null, firstCatcherContact: null, damageObserved: [], contacts: [], trajectory: [] };
    const scalars = event => Object.fromEntries(Object.entries(event).filter(([, value]) => value === null
      || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'));
    const contact = event => ({ ...scalars(event), pos: point(event.pos), normal: point(event.normal) });
    let sampledTick = -1;
    let animationFrame;
    function sample(kind) {
      if (!participants) return;
      const { payloadId, payloadGeneration, playerId } = participants;
      const current = state.entities.get(payloadId);
      receipts.trajectory.push({ kind, tick: state.tick, simTime: state.simTime,
        payload: current?.occupantGeneration === payloadGeneration ? bodySample(current) : null,
        pilot: bodySample(state.entities.get(playerId)), catcher: bodySample(state.entities.get(catcher.id)),
        line: state.render.combatLine?.tether?.attachmentId ?? null });
    }
    function sampleFrame() {
      if (receipts.trajectory.length >= 120) return;
      if (!participants) {
        const line = state.render.combatLine?.tether;
        const packet = sf.simLaneDiag?.().combatDrawPackets;
        const admission = state.render.continueAdmission;
        const boot = document.getElementById('boot-overlay');
        const style = boot && getComputedStyle(boot);
        const obscured = boot && !boot.hidden && boot.getClientRects().length && style.display !== 'none'
          && style.visibility !== 'hidden' && Number(style.opacity) > 0.01;
        if (state.mode === 'flight' && state.timeScale > 0 && !state.ui?.docked
            && !state.render.flightVeilHoldsSim && !document.body.classList.contains('ui-modal-open')
            && !obscured && document.visibilityState === 'visible'
            && state.render.worldSubmittedFrames > 0 && Number.isFinite(state.render.firstPlayableFrameAt)
            && admission?.started === true && Number.isSafeInteger(admission.uncoveredFrame)
            && state.render.worldSubmittedFrames >= admission.uncoveredFrame && admission.picture?.tick === savedTick
            && contextActionAllowed(state, 'massline') && packet?.epoch > initialEpoch && packet.tick >= savedTick
            && line?.worldEpoch === packet.epoch && line.attachmentId === attachmentId) {
          const pilot = state.entities.get(state.playerId);
          const payload = state.entities.get(line.targetId);
          catcher = state.entityList.find(entity => entity?.data?.fixtureMarker === marker);
          if (pilot?.alive !== false && pilot?.occupantGeneration === line.sourceGeneration
              && payload?.data?.fixtureMarker === payloadMarker && payload.occupantGeneration === line.targetGeneration
              && catcher?.alive !== false && Number.isSafeInteger(catcher?.occupantGeneration)) {
            participants = { playerId: pilot.id, playerGeneration: pilot.occupantGeneration,
              payloadId: payload.id, payloadGeneration: payload.occupantGeneration, catchId: catcher.id,
              catchGeneration: catcher.occupantGeneration, startTick: state.tick, packetTick: packet.tick,
              worldEpoch: line.worldEpoch, attachmentId, uncoveredFrame: admission.uncoveredFrame, inputContext: inputContextFor(state) };
            receipts.start = { ...participants, payloadPos: point(payload.pos), payloadVel: point(payload.vel),
              catchPos: point(catcher.pos), catchHull: catcher.hull, catchShield: catcher.shield, catchArmor: catcher.armorHp };
          }
        }
      }
      if (participants && state.tick >= sampledTick + 6) {
        sampledTick = state.tick;
        sample('frame');
      }
      animationFrame = requestAnimationFrame(sampleFrame);
    }
    window.__sfPreparedImpact = receipts;
    sampleFrame();
    const listeners = {
      'massline:throw'(event) {
        if (participants && event.payloadId === participants.payloadId && event.payloadGeneration === participants.payloadGeneration
            && event.cut?.accepted && event.cut.attachmentId === attachmentId && !receipts.throw) {
          receipts.throw = { ...scalars(event), cut: scalars(event.cut),
            prediction: event.prediction ? { ...scalars(event.prediction), predicted: point(event.prediction.predicted) } : null };
          sample('throw');
        }
      },
      'massline:releaseValidated'(event) {
        if (event.releaseId === receipts.throw?.releaseId) {
          receipts.releaseValidated = scalars(event);
          sample('release-validated');
        }
      },
      'physics:impact'(event) {
        if (!participants || event.tick < participants.startTick || event.backend !== 'rapier-dynamic') return;
        const { payloadId, payloadGeneration } = participants;
        if (((event.aId === payloadId && event.aGeneration === payloadGeneration)
            || (event.bId === payloadId && event.bGeneration === payloadGeneration))
            && receipts.contacts.length < 16) {
          receipts.contacts.push(contact(event));
        }
        const direct = event.aId === payloadId && event.aGeneration === payloadGeneration
          && event.bId === catcher.id && event.bGeneration === participants.catchGeneration;
        const reversed = event.bId === payloadId && event.bGeneration === payloadGeneration
          && event.aId === catcher.id && event.aGeneration === participants.catchGeneration;
        if ((direct || reversed) && (!receipts.firstCatcherContact || event.tick < receipts.firstCatcherContact.tick)) {
          receipts.firstCatcherContact = contact(event);
        }
        if ((direct || reversed) && event.tick > receipts.throw?.tick && event.playerCaused === true
            && event.playerInvolved === false && event.causalActorId === payloadId && !receipts.impact) {
          receipts.impact = contact(event);
          sample('catch-contact');
        }
      },
      'combat:collisionConsequence'(event) {
        if (!participants || !receipts.throw || event.tick <= receipts.throw.tick || receipts.consequence) return;
        if (event.targetId === participants.catchId && event.targetGeneration === participants.catchGeneration
            && event.otherId === participants.payloadId && event.otherGeneration === participants.payloadGeneration
            && event.provenance?.actorId === participants.playerId && event.damageApplied === true) {
          receipts.consequence = { ...scalars(event), provenance: scalars(event.provenance) };
        }
      },
      'combat:damage'(event) {
        if (!participants) return;
        const { payloadId, payloadGeneration, playerId, catchGeneration } = participants;
        if (event.targetId === catcher.id && receipts.damageObserved.length < 8) {
          receipts.damageObserved.push({ ...scalars(event), origin: event.origin ? scalars(event.origin) : null });
        }
        if (receipts.throw && event.targetId === catcher.id && event.targetGeneration === catchGeneration
            && event.impactorId === payloadId && event.impactorGeneration === payloadGeneration
            && event.origin?.kind === 'massline_whip' && event.origin.id === payloadId && event.attackerId === playerId
            && event.applied > 0 && !receipts.damage) {
          receipts.damage = { targetId: event.targetId, targetGeneration: event.targetGeneration,
            impactorId: event.impactorId, impactorGeneration: event.impactorGeneration,
            tick: event.tick, observedTick: state.tick, observedAt: performance.now(),
            submittedFrames: state.render.worldSubmittedFrames, attackerId: event.attackerId, applied: event.applied,
            origin: scalars(event.origin), pos: point(event.pos),
            before: event.before ? scalars(event.before) : null, after: event.after ? scalars(event.after) : null };
        }
      },
    };
    const dispose = Object.entries(listeners).map(([name, listener]) => bus.on(name, listener));
    window.__finishPreparedImpact = () => {
      cancelAnimationFrame(animationFrame);
      for (const off of dispose) off();
      sample('final');
      return receipts;
    };
  }, { marker: impactPlan.marker, payloadMarker: expected.line.targetMarker, attachmentId,
    savedTick: expected.motion.tick, initialEpoch: evidence.before.combat?.epoch ?? 0 });
}

async function exercisePreparedImpact(page, output, restored, start) {
  assert(start && Number.isSafeInteger(start.catchGeneration), 'prepared catcher and restored crate must be live bodies');
  assert.equal(start.attachmentId, restored.line?.attachmentId);
  assert.equal(start.payloadGeneration, restored.line?.targetGeneration);
  evidence.preparedImpact = { start, receipts: null };
  try {
    const hold = evidence.preparedImpact.hold = await page.evaluate(() => window.__SF_LANE_FORCE__?.({ holdRepliesMs: 4400 }));
    assert(hold?.holdRepliesUntilMs, 'compatibility reply hold did not arm');
    await page.keyboard.press('f');
    await page.waitForFunction(() => {
      const { throw: release, damage } = window.__sfPreparedImpact;
      return release?.physicsEarned === true && damage?.tick > release.tick
        && window.SF.state.render.worldSubmittedFrames > damage.submittedFrames;
    }, null, { timeout: 5200 });
    const damage = await page.evaluate(() => window.__sfPreparedImpact.damage);
    assert(damage.observedAt < hold.holdRepliesUntilMs, 'settled Whip damage waited on the compatibility reply');
    await page.screenshot({ path: path.join(output, 'impact.png'), timeout: 10_000 });
    evidence.screenshot = 'impact.png';
    await page.evaluate(() => window.__SF_LANE_FORCE__?.({ holdRepliesMs: 0 }));
    await page.waitForFunction(() => {
      const { throw: release, releaseValidated, impact } = window.__sfPreparedImpact;
      return releaseValidated?.releaseId === release.releaseId && impact?.tick > release.tick && impact.dp > 0;
    }, null, { timeout: 8000 });
    const receipts = await page.evaluate(() => window.__sfPreparedImpact);
    assert.equal(receipts.throw.cut.attachmentId, restored.line.attachmentId);
    assert(receipts.firstCatcherContact.tick > receipts.throw.tick, 'prepared Atlas was contacted before the Line released');
    assert.equal(receipts.damage.targetGeneration, start.catchGeneration);
    assert.equal(receipts.damage.attackerId, start.playerId);
    evidence.preparedImpact.settled = await page.waitForFunction(({ catchId, catchGeneration, catchHull, catchShield, catchArmor }) => {
      const sf = window.SF;
      const entity = sf.state.entities.get(catchId);
      const contactTick = window.__sfPreparedImpact.impact.tick;
      if (sf.simLaneDiag?.().combatDrawPackets?.tick <= contactTick || sf.state.render.combatLine?.tether) return false;
      if (entity?.occupantGeneration !== catchGeneration
          || (entity.hull >= catchHull && (entity.shield ?? 0) >= (catchShield ?? 0)
            && (entity.armorHp ?? 0) >= (catchArmor ?? 0))) return false;
      return { tick: sf.state.tick, id: entity.id, generation: entity.occupantGeneration,
        hull: entity.hull, shield: entity.shield, armor: entity.armorHp };
    }, start, { timeout: 4000 }).then(consumePageConditionValue);
  } finally {
    await page.evaluate(() => window.__SF_LANE_FORCE__?.({ holdRepliesMs: 0 })).catch(() => null);
    evidence.preparedImpact.receipts = await page.evaluate(() => window.__finishPreparedImpact()).catch(() => null);
  }
}

async function exerciseLine(page, restored, captureFrame, publishReport) {
  const target = restored.line.targetId;
  const generation = restored.line.targetGeneration;
  const orbit = evidence.lineExercise = { orbit: null, throw: null, impact: null };
  await page.evaluate(() => {
    const { bus, state } = window.SF;
    window.__sfRuntimeLineExercise = { throws: [], impacts: [] };
    bus.on('massline:throw', (event) => {
      const rows = window.__sfRuntimeLineExercise.throws;
      if (rows.length < 8) rows.push({ event, worldSubmitted: state.render.worldSubmittedFrames });
    });
    bus.on('physics:impact', (event) => {
      const rows = window.__sfRuntimeLineExercise.impacts;
      if (event?.playerCaused && rows.length < 32) rows.push(event);
    });
  });
  await page.keyboard.down('w');
  await page.keyboard.down('d');
  try {
    await page.waitForFunction(({ id, generation, start, workerPicture }) => {
      const { state } = window.SF;
      const line = state.render.combatLine?.tether;
      const intent = state.flightRuntime?.angularIntent;
      const workerDraw = state.render.workerPicture?.receipt;
      const displayed = workerDraw?.lineFrame?.attachment;
      return line?.targetId === id && line?.targetGeneration === generation
        && intent?.active === true && ['orbit-assist', 'swing-carry'].includes(intent.kind) && intent.tick > start
        && (!workerPicture || (workerDraw?.coverageTick > start && displayed?.targetId === id
          && displayed.targetGeneration === generation));
    }, { id: target, generation, start: restored.tick, workerPicture }, { timeout: 9000 });
    orbit.orbit = await page.evaluate(() => {
      const { state } = window.SF;
      const line = state.render.combatLine.tether;
      return { intent: { ...state.flightRuntime.angularIntent }, player: line.source.pos, payload: line.target.pos,
        worker: state.render.workerPicture?.receipt };
    });
    await captureFrame('orbit.png');
    if (nativeHiddenWindow) await publishReport();
  } finally {
    await page.keyboard.up('d');
    await page.keyboard.up('w');
  }
  await page.keyboard.press('f');
  const acceptedThrow = await page.waitForFunction(({ id, generation, start }) => {
    const { state } = window.SF;
    const accepted = window.__sfRuntimeLineExercise.throws.find(({ event }) => event.tick > start
      && event.payloadId === id && event.payloadGeneration === generation && event.cut?.accepted === true);
    return !state.render.combatLine?.tether && accepted?.event;
  }, { id: target, generation, start: restored.tick }, { timeout: 9000 });
  orbit.throw = await consumePageConditionValue(acceptedThrow);
  if (nativeHiddenWindow) await publishReport();
  const submittedThrow = await page.waitForFunction(({ releaseId, workerPicture }) => {
    const { state } = window.SF;
    const render = state.render;
    const accepted = window.__sfRuntimeLineExercise.throws.find(({ event }) => event.releaseId === releaseId);
    if (!accepted || render.combatLine?.tether) return false;
    if (workerPicture) {
      const receipt = render.workerPicture?.receipt;
      return receipt?.coverageTick >= accepted.event.tick && receipt.lineFrame?.attachment === null && receipt;
    }
    if (render.workerPictureRecovering || render.contextRecovery?.pending
      || render.renderer?.getContext?.()?.isContextLost() !== false
      || render.worldSubmittedFrames <= accepted.worldSubmitted || state.tick <= accepted.event.tick) return false;
    return { tick: state.tick, worldSubmitted: render.worldSubmittedFrames };
  }, { releaseId: orbit.throw.releaseId, workerPicture }, { timeout: 9000 });
  orbit.throwPicture = await consumePageConditionValue(submittedThrow);
  await captureFrame('throw.png');
  if (nativeHiddenWindow) await publishReport();
  await delay(1500);
  const impact = page.evaluate(({ id, playerId }) => window.__sfRuntimeLineExercise.impacts.find((event) =>
    (event.aId === id && event.bId !== playerId) || (event.bId === id && event.aId !== playerId)) ?? null,
  { id: target, playerId: restored.player.id });
  orbit.impact = await (nativeHiddenWindow ? Promise.race([impact, delay(5000, null)]) : impact);
}

function rememberError(kind, message) {
  if (evidence.recentErrors.length >= 16) evidence.recentErrors.shift();
  evidence.recentErrors.push({ kind, message: String(message).slice(0, 600) });
}

async function readStatus(page) {
  const read = page.evaluate(() => {
    const sf = window.SF;
    const state = sf?.state;
    const player = state?.entities?.get(state.playerId);
    const line = state?.render?.combatLine?.tether;
    const target = line ? state.entities.get(line.targetId) : null;
    const lane = sf?.simLaneDiag?.();
    const localActors = state?.render?.combatActors;
    const localCombat = sf?.ctx?.simLane === 'main' && localActors?.active === true
      ? { mode: 'local', epoch: localActors.epoch, tick: localActors.coverageTick } : null;
    const continuePicture = state?.render?.continueAdmission;
    const render = state?.render;
    const canvas = document.getElementById('gl-canvas');
    const readiness = sf?.authoredVisualReadiness?.();
    const point = entity => ({ x: entity.pos.x, z: entity.pos.z });
    const blockers = rows => Array.isArray(rows) ? rows.slice(0, 12).map(({ kind, role, id, defId, status, hook, metadata }) =>
      ({ kind, role, id: id ?? metadata?.id, defId, status, hook })) : rows;
    const windowRoots = state?.mode === 'loading' && readiness && !readiness.pipelineReady
      ? [...new Set([state.playerId, ...blockers(readiness.openingGatePending).map(row => row.id)])]
        .slice(0, 6).map(id => {
          const actor = localActors?.entities.get(id);
          const facade = state.entities.get(id);
          const root = render.meshes?.get(id);
          return { id, facadeLife: facade?.occupantGeneration, facadeStatus: facade?.mesh?.userData?.authoredAssetState,
            rootLife: root?.userData?.presentationOccupantGeneration, rootStatus: root?.userData?.authoredAssetState,
            actorLife: actor?.occupantGeneration, actorOwnsRoot: root != null && actor?.mesh === root,
            rootEpoch: root?.userData?.combatActorEpoch, packetEpoch: localActors?.epoch };
        }) : null;
    const terminal = document.querySelector('[data-startup-failure="true"], [data-startup-failure="failed"]');
    const visualFail = (document.body?.innerText ?? '').match(/Loaded game assets failed to load[^\n]*/i);
    const boot = document.getElementById('boot-overlay');
    const bootStyle = boot && getComputedStyle(boot);
    return {
      mode: state?.mode ?? null, docked: state?.ui?.docked === true, sector: state?.world?.currentSectorId ?? null,
      tick: state?.tick ?? null, simTime: state?.simTime ?? null, timeScale: state?.timeScale ?? null,
      loadingProgress: state?.loadingProgress ?? null,
      events: window.__sfRuntimeContinueEvents ?? [],
      player: player ? { id: player.id, generation: player.occupantGeneration, defId: player.data?.defId,
        hull: player.hull, pos: point(player) } : null,
      combat: lane?.combatDrawPackets ?? localCombat,
      continuePicture: continuePicture ? { admission: continuePicture.admission, receipt: continuePicture.receipt,
        picture: continuePicture.picture, submittedFrame: continuePicture.submittedFrame,
        uncoveredFrame: continuePicture.uncoveredFrame, started: continuePicture.started ?? false,
        acknowledgements: continuePicture.acknowledgements ?? 0,
        veilHeld: state.render.flightVeilHoldsSim ?? null, workerClockRequested: lane?.workerClockRequested ?? null,
        worker: lane?.workerClockLastDiagnostics?.continueAdmission ?? null } : null,
      worldSubmitted: state?.render?.worldSubmittedFrames ?? 0,
      windowKtx2ParkTrim: render?.windowKtx2ParkTrim ?? null,
      windowParkCacheTrim: render?.windowParkCacheTrim ?? null,
      windowGpuBackingPark: render?.windowGpuBackingPark ?? null,
      workerOpeningPreferred: render?.workerOpeningPreferred === true,
      video: state?.settings?.video ? { preset: state.settings.video.qualityPreset,
        graph: state.settings.video.renderGraph === true, scale: state.settings.video.renderScale,
        devicePixelRatio: window.devicePixelRatio } : null,
      workerPicture: render?.workerPictureStatus ? {
        status: render.workerPictureStatus,
        held: continuePicture?.workerSubmission?.picture,
        heldSequence: continuePicture?.workerSubmission?.sequence,
        active: render.workerPicture?.receipt,
        isOnWorkerCanvas: canvas?.isConnected && canvas.getClientRects().length > 0
          && canvas !== render.renderer?.domElement && render.windowGpuParked === true,
        covered: Boolean(document.querySelector('#sf-world-hold, #sf-focus-pause')),
        observation: render.workerPictureObservation,
        assetMemory: render.workerPictureAssetMemory,
        gpuHandoffs: render.workerPictureGpuHandoffs,
        lifecycle: sf.loop?.getLifecycleState?.(),
        documentHidden: document.hidden,
      } : null,
      line: line ? { attachmentId: line.attachmentId, sourceId: line.sourceId, sourceGeneration: line.sourceGeneration,
        targetId: line.targetId, targetGeneration: line.targetGeneration, restLength: line.restLength, epoch: line.worldEpoch,
        target: target ? { generation: target.occupantGeneration, type: target.type, marker: target.data?.fixtureMarker } : null,
      } : null,
      readiness: readiness ? { ready: readiness.ready, pipelineReady: readiness.pipelineReady,
        blockers: blockers(readiness.flightReadyBlockers), pending: blockers(readiness.openingGatePending), windowRoots } : null,
      openingGpu: terminal || visualFail ? {
        recovery: render?.contextRecovery,
        ledger: render?.openingCookLedger?.slice(-32),
        firstPictureFailure: render?.openingFirstPictureFailure,
        gpu: render?.renderer?.info ? {
          memory: render.renderer.info.memory,
          programs: render.renderer.info.programs?.length ?? null,
        } : null,
      } : null,
      bootVisible: Boolean(boot && !boot.hidden && boot.getClientRects().length && bootStyle.display !== 'none'
        && bootStyle.visibility === 'visible' && Number(bootStyle.opacity) > 0.01),
      bootText: boot?.innerText?.trim().slice(0, 600) ?? null,
      failure: terminal?.innerText?.trim().slice(0, 600) || visualFail?.[0] || null,
    };
  });
  if (!workerPicture && !nativeHiddenWindow) return read;
  let timer;
  try {
    return await Promise.race([read, new Promise((_, reject) => {
      timer = setTimeout(() => {
        const error = new Error('Electron renderer did not answer the Continue status query within 5 seconds');
        error.code = 'CONTINUE_STATUS_TIMEOUT';
        reject(error);
      }, 5000);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

function checkWorkerPicture(active) {
  const { held, heldSequence, active: receipt, status, isOnWorkerCanvas, covered } = active.workerPicture;
  assert(status.status === 'worker' && isOnWorkerCanvas && !covered,
    'Continue did not display an uncovered worker frame');
  const stage = active.continuePicture.picture;
  assert.equal(held.coverageTick, expected.motion.tick);
  assert.equal(held.presentationSequence, heldSequence);
  assert(receipt.coverageTick > held.coverageTick && receipt.presentationSequence > heldSequence,
    'Continue stayed on the exact saved receipt instead of advancing');
  for (const draw of [held, receipt]) {
    assert.equal(draw.epoch, stage.epoch);
    assert.equal(draw.admissionGeneration, stage.admission);
    assert.equal(draw.playerId, stage.playerId);
    assert.equal(draw.cameraFrame.playerGeneration, stage.playerGeneration);
    assert.equal(draw.cameraFrame.sectorId, stage.sectorId);
    assert.equal(draw.cameraFrame.enterSerial, stage.enterSerial);
    const line = draw.lineFrame.attachment;
    assert.equal(line.attachmentId, expected.line.attachmentId);
    assert.equal(line.remote, false);
    assert.equal(line.targetId, active.line.targetId);
    assert.equal(line.targetGeneration, active.line.targetGeneration);
  }
}
