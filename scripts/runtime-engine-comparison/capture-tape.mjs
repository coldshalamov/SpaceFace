// Capture a Foundry fight or its tick-indexed inputs through the production sim host.
// Use --replay=<reference-tape.json> to replay those inputs and print authority proof and timing.
// --radius-query-stats adds step-grid query, candidate, and rebuild counts to a replay report.
// --system-tail-tick=252 adds instrumented system attribution for an authority tick and the eight slowest steps.
// --checkpoint-range=152:182 adds actor rows for a bounded interval. Its timings are diagnostic only.
// --authority-zoom=235 supplies the recorded commanded glass zoom during replay setup.
// --unstamped-scan-profile adds membership scan counters to that authority profile.
// No renderer, no game boot, no alternate solver: every frame row is read after the
// same createSimHost production step used by the worker lane.

process.env.SPACEFACE_PLAYER_STORE_DIR = '';

import { mkdirSync, writeFileSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TAPE_SCHEMA, CAPTURE_INTERFACE_VERSION, DEFAULT_ROUND, DEFAULT_SEED,
  DEFAULT_WIDTH, DEFAULT_HEIGHT, validateTape, summarizeTape,
} from './tape-schema.mjs';
import { resolveEntityVisual, staticGlbVisual, stableHash, releaseAssetIndex } from './visual-recipes.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));
const MAX_VISUAL_TAPE_STEPS = 1200;
const MAX_REFERENCE_TAPE_STEPS = 7200;
const MAX_REFERENCE_TAPE_BYTES = 4 * 1024 * 1024;
const ROUND = Number(argv.round || DEFAULT_ROUND);
const INPUT_ONLY = argv['input-only'] === true;
const REPLAY = argv.replay;
const CHECKPOINT_RANGE = argv['checkpoint-range'];
const AUTHORITY_ZOOM = argv['authority-zoom'];
const SYSTEM_TAIL = argv['system-tail-tick'];
const SYSTEM_TAIL_TICKS = typeof SYSTEM_TAIL === 'string' ? SYSTEM_TAIL.split(',').map(Number) : [];
const UNSTAMPED_SCAN_PROFILE = argv['unstamped-scan-profile'] === true;
const STEPS = Number(argv.steps ?? 600);
const WARM = INPUT_ONLY ? 0 : Number(argv.warm ?? 120);
const SEED = Number(argv.seed || DEFAULT_SEED);
const OUT = String(argv.out || join(ROOT, '.devshots/runtime-engine-comparison', INPUT_ONLY
  ? `reference-round${ROUND}-seed${SEED}.json` : `foundry-round${ROUND}-seed${SEED}.tape.json`));
const MORTAL = INPUT_ONLY || argv.mortal === true;
if (REPLAY !== undefined && (typeof REPLAY !== 'string' || !REPLAY || INPUT_ONLY)) {
  throw new Error('Use --replay=<reference-tape.json> without --input-only');
}
if (CHECKPOINT_RANGE !== undefined && (!REPLAY || !/^\d+:\d+$/.test(String(CHECKPOINT_RANGE)))) {
  throw new Error('--checkpoint-range requires --replay and first:last authority ticks');
}
if (AUTHORITY_ZOOM !== undefined && (!REPLAY || typeof AUTHORITY_ZOOM !== 'string'
    || !Number.isFinite(Number(AUTHORITY_ZOOM)) || Number(AUTHORITY_ZOOM) <= 0 || Number(AUTHORITY_ZOOM) > 2000)) {
  throw new Error('--authority-zoom requires --replay and a positive zoom up to 2000');
}
if (SYSTEM_TAIL !== undefined && (REPLAY === undefined || typeof SYSTEM_TAIL !== 'string'
    || !/^[1-9]\d*(?:,[1-9]\d*){0,7}$/.test(SYSTEM_TAIL)
    || !SYSTEM_TAIL_TICKS.every(Number.isSafeInteger))) {
  throw new RangeError('--system-tail-tick requires --replay and one to eight positive integer authority ticks');
}
if (UNSTAMPED_SCAN_PROFILE && SYSTEM_TAIL === undefined) {
  throw new Error('--unstamped-scan-profile requires --system-tail-tick');
}
if (REPLAY === undefined) {
  // A visual tape retains every draw and cue through final validation and serialization.
  const maxSteps = INPUT_ONLY ? MAX_REFERENCE_TAPE_STEPS : MAX_VISUAL_TAPE_STEPS;
  if (typeof argv.steps === 'boolean' || !Number.isInteger(STEPS) || STEPS < 1 || STEPS > maxSteps) {
    throw new RangeError(`--steps must be an integer from 1 through ${maxSteps}`);
  }
  if (!INPUT_ONLY && (typeof argv.warm === 'boolean' || !Number.isInteger(WARM) || WARM < 0 || WARM > MAX_VISUAL_TAPE_STEPS)) {
    throw new RangeError(`--warm must be an integer from 0 through ${MAX_VISUAL_TAPE_STEPS}`);
  }
  if (INPUT_ONLY && (!Number.isInteger(SEED) || SEED < 1 || SEED > 0xffffffff)) {
    throw new RangeError('Input captures require a positive 32-bit seed');
  }
} else {
  const input = statSync(REPLAY);
  if (!input.isFile() || input.size > MAX_REFERENCE_TAPE_BYTES) {
    throw new RangeError('--replay requires a reference input file of at most 4 MiB');
  }
}
const { createSimHost } = await import('../lib/simWorkerHost.mjs');
const { createSimCommandRing, pushLaneCommand } = await import('../../src/sim/runtime/simCommandChannel.js');
const { createBus } = await import('../../src/core/eventBus.js');
const { createGameState } = await import('../../src/core/gameState.js');
const { applyQualityPreset } = await import('../../src/core/videoSettingsDefaults.js');
const { SWARM_RULESET, SWARM_WAVE_MAX, SWARM_DEEP_WAVE_MAX } = await import('../../src/data/swarmMode.js');
const { crucibleSetupFor, requestCrucibleRun, CRUCIBLE_ARENA_ID, CRUCIBLE_DEFAULT_STARTER_ID } = await import('../../src/ui/crucibleLaunch.js');
const { swarmStartAtRound, swarmArcadeSeedFor } = await import('../../src/data/swarmLadder.js');

function swarmOptions(startWave, seed, arenaId = CRUCIBLE_ARENA_ID) {
  const bus = createBus();
  let opts = null;
  bus.on('game:new', (payload) => { opts = structuredClone(payload); });
  const setup = crucibleSetupFor({
    starterId: CRUCIBLE_DEFAULT_STARTER_ID,
    arenaId,
    ruleset: SWARM_RULESET,
    seed,
    startWave,
  });
  if (!setup?.ok) throw new Error('swarm setup refused');
  const launch = setup.value;
  // Enter through the same round-start resume receipt as the ordinary Deep door.
  // The default starter fit comes from the original recorder setup in both paths.
  if (startWave > SWARM_WAVE_MAX) {
    launch.resume = {
      seed, arenaId, wave: startWave,
      run: { wave: startWave - 1, telemetry: { deepContinued: true } },
    };
  }
  if (!requestCrucibleRun(bus, launch, SWARM_RULESET)) throw new Error('swarm setup refused');
  return opts;
}

async function initLane(lane, config, { scheduledVitals = false } = {}) {
  const scenarioContract = JSON.parse(readFileSync(join(ROOT, 'src/data/scenarios/47a.scenario.json'), 'utf8'));
  const ready = await lane.init({ profile: 'production', scenarioContract, ...config });
  const ring = createSimCommandRing();
  let tick = 0;
  let ackJournalEnd = ready?.initRebuild?.end || 0;
  return async (steps, ...commands) => {
    for (const command of commands) pushLaneCommand(ring, command);
    // Authority replays consume committed state directly. Use the flight lane's
    // scheduled vitals path while stepping and retain full RPC replies for setup.
    const light = scheduledVitals && steps > 0 && commands.length === 0;
    const reply = await lane.tick({
      tick: ++tick, steps, ackJournalEnd, commands: ring.drain(),
      replyDetail: !light, vitalsMode: light ? 'scheduled' : undefined,
    });
    ackJournalEnd = reply?.rebuild?.end ?? reply?.journal?.end ?? ackJournalEnd;
    return reply;
  };
}

async function launchSwarm(send, opts) {
  const boot = await send(0, { kind: 'mode', mode: 'loading' },
    { kind: 'rpc', id: 'capture-boot', op: 'newGameBoot', args: { opts } });
  const ack = boot?.rpcAcks?.find((row) => row.id === 'capture-boot');
  if (ack?.result?.ok !== true) throw new Error(`boot refused: ${JSON.stringify(ack)}`);
  await send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: null } });
  return send(1, { kind: 'mode', mode: 'flight' });
}

function shutdownLane(lane) {
  const save = lane.host.registry?.get('save');
  if (save) save._suppressUnloadExitSave = true;
  lane.shutdown();
}

function observeDeepReinforcements(lane, wave, activeBaseTick) {
  const rows = [];
  lane.host.bus.on('run:waveMaterialized', receipt => {
    if (receipt?.wave !== wave || !receipt.reinforcement || !(receipt.admitted > 0)) return;
    const waveOwner = lane.host.registry.get('survivalWave');
    const { tick } = lane.host.state;
    // The owner inserts this batch's admitted ids at the tail immediately before its receipt.
    const lives = [...waveOwner._cohort].slice(-receipt.admitted).map(([id, { entity }]) => ({
      id, occupantGeneration: entity?.occupantGeneration,
    }));
    rows.push({ index: waveOwner._reinforceIndex - 1, authorityTick: tick,
      tapeTick: tick - activeBaseTick(), waveTick: receipt.atTick,
      enemyId: receipt.enemyId, admitted: receipt.admitted, lives });
  });
  return rows;
}

function replayTimingSummary(samples) {
  samples.sort((a, b) => a - b);
  const percentile = (q) => samples[Math.ceil(q * samples.length) - 1] ?? null;
  return {
    samples: samples.length, p50: percentile(0.50), p95: percentile(0.95),
    p99: percentile(0.99), max: samples.at(-1) ?? null,
  };
}

function radiusQueryStats(state) {
  // Cumulative step-grid counters flushed by core into the perf runtime each step.
  // The old hash's query-cache hit/miss fields have no grid equivalent and are dropped.
  const c = state.perfRuntime?.getReport?.()?.counters?.spatialQuery;
  return c ? {
    builds: c.builds, rebuilds: c.rebuilds, coverRebuilds: c.coverRebuilds,
    refits: c.refits, queries: c.queries, candidates: c.candidates,
  } : null;
}

function createSystemTail(profiler, selectedAuthorityTicks, registry) {
  const limit = 8;
  const slowest = [];
  const selected = new Map();
  function summarizeImpactListeners(row) {
    if (!row) return row;
    const summaries = new Map();
    const summarizeListener = listenerRow => {
      let summary = summaries.get(listenerRow);
      if (summary) return summary;
      const { listener, inclusiveNs, selfNs, ...identity } = listenerRow;
      let sourceHint;
      if (typeof listener === 'function') {
        try {
          sourceHint = Function.prototype.toString.call(listener).slice(0, 280).replace(/\s+/g, ' ');
        } catch (_) { /* Listener identity is still available as an ordinal. */ }
      }
      summary = { ...identity, inclusiveMs: inclusiveNs / 1e6, selfMs: selfNs / 1e6,
        ...(sourceHint ? { sourceHint } : {}) };
      summaries.set(listenerRow, summary);
      return summary;
    };
    const output = { ...row };
    for (const key of ['physicsImpacts', 'projectileSweep']) {
      const phase = row[key];
      if (!phase?.listenersBySelfTime) continue;
      output[key] = { ...phase,
        listenersBySelfTime: phase.listenersBySelfTime.map(summarizeListener),
        listenersByInclusiveTime: phase.listenersByInclusiveTime.map(summarizeListener),
      };
    }
    return output;
  }
  function retainListenerRows(profile) {
    if (!profile) return {};
    const rows = [...profile.rows.values()];
    return {
      listenerOmittedCalls: profile.omittedCalls,
      listenersBySelfTime: rows.sort((a, b) => b.selfNs - a.selfNs).slice(0, 16),
      listenersByInclusiveTime: rows.sort((a, b) => b.inclusiveNs - a.inclusiveNs).slice(0, 4),
    };
  }
  return {
    record(proof, stepMs, serviceCpuMs, beforeProfilerTick) {
      if (profiler.ticksMeasured !== beforeProfilerTick + 1) return;
      const selectedTick = selectedAuthorityTicks.includes(proof.lastAuthorityTick);
      const keepInTail = slowest.length < limit || stepMs > slowest.at(-1).stepMs;
      if (!selectedTick && !keepInTail) return;
      const tick = profiler.lastTick();
      const tacticalPhases = tick.systems.filter(({ id }) => id.startsWith('tacticalAI.brain.'));
      const stack = tacticalPhases.length ? registry.get('tacticalAI')?.brain : null;
      const impactPhases = tick.systems.filter(({ id }) => id === 'physics.impacts' || id.startsWith('physics.impacts.'));
      const sweepPhases = tick.systems.filter(({ id }) => id.startsWith('physics.sweep.'));
      const physics = registry.get('physics')?._diag;
      const impacts = impactPhases.length ? physics?.lastImpactProfile : null;
      const sweep = sweepPhases.length ? physics?.lastProjectileHitProfile : null;
      const row = {
        authorityTick: proof.lastAuthorityTick,
        tapeTick: proof.gameplaySamples - 1,
        stepMs,
        serviceCpuMs,
        profiledStepMs: tick.ms,
        systems: tick.systems.sort((a, b) => b.ms - a.ms).slice(0, 10),
        ...(impacts ? { physicsImpacts: {
          fresh: impacts.fresh, carried: impacts.carried, emitted: impacts.emitted, phases: impactPhases,
          ...retainListenerRows(impacts.listeners),
        } } : {}),
        ...(sweep ? { projectileSweep: { emits: sweep.emits, phases: sweepPhases,
          ...retainListenerRows(sweep),
        } } : {}),
        ...(stack ? { tacticalStack: {
          tick: stack.lastTick,
          rosterMembers: stack.orderedMemberScratch.length,
          sensorRefreshes: stack.refreshMemberIdsScratch.length,
          dueMembers: stack.lastDueMembers.size,
          phases: tacticalPhases,
        } } : {}),
      };
      if (selectedTick) selected.set(row.authorityTick, row);
      if (keepInTail) {
        slowest.push(row);
        slowest.sort((a, b) => b.stepMs - a.stepMs);
        if (slowest.length > limit) slowest.pop();
      }
    },
    report() {
      return {
        ...(selectedAuthorityTicks.length === 1
          ? { selectedAuthorityTick: selectedAuthorityTicks[0],
            selected: summarizeImpactListeners(selected.get(selectedAuthorityTicks[0]) ?? null) }
          : { selectedAuthorityTicks,
            selected: selectedAuthorityTicks.map(tick => summarizeImpactListeners(selected.get(tick) ?? null)) }),
        slowest: slowest.map(summarizeImpactListeners),
        systemTimeBasis: 'instrumented system elapsed milliseconds; nested phase rows overlap their parent system',
      };
    },
  };
}

async function replayReference(path) {
  const tapeText = readFileSync(path, 'utf8');
  const tape = JSON.parse(tapeText);
  const tapeSha256 = createHash('sha256').update(tapeText).digest('hex');
  const { settings } = createGameState(tape.seed);
  applyQualityPreset(settings, 'high');
  Object.assign(settings.video, { frameCap: 60, vsync: true, renderScale: 1, dynamicResolution: false });
  Object.assign(settings.gameplay, { adaptiveCombatPace: false, gameSpeed: 1, stuntMoments: 'flow', pauseOnFocusLoss: false });
  settings.accessibility.firstLightOffered = true;
  const lane = createSimHost({ onFlightCommit: () => true, poseTableOwnsTransforms: () => true });
  const stepTimes = [];
  let serviceCpuUs = 0;
  const cpuUsage = process.threadCpuUsage ?? process.cpuUsage;
  let profiler;
  let configureUnstampedScan;
  try {
    const send = await initLane(lane, {
      seed: tape.seed,
      clockMode: 'worker-local',
      combatDrawTransport: 'shared',
      shipInputSnapshots: false,
      referenceInputTape: tape,
      referenceCheckpointRange: CHECKPOINT_RANGE?.split(':').map(Number),
      viewport: { w: 1536, h: 864 },
      settings,
    }, { scheduledVitals: true });
    await launchSwarm(send, swarmOptions(tape.wave, tape.seed, tape.arenaId));
    if (AUTHORITY_ZOOM !== undefined) {
      await send(0, { kind: 'camera', p: { zoom: Number(AUTHORITY_ZOOM) } });
    }
    const state = lane.host.state;
    const inputTape = lane.host.referenceInputTape;
    const reinforcements = tape.wave > SWARM_WAVE_MAX
      ? observeDeepReinforcements(lane, tape.wave, () => inputTape.readProgress().firstAuthorityTick - 1) : null;
    let proof = inputTape.readProgress();
    const countRadiusQueries = argv['radius-query-stats'] === true;
    let spatialAtStart = countRadiusQueries && proof.start ? radiusQueryStats(state) : null;
    let systemTail;
    let unstampedScan;
    if (UNSTAMPED_SCAN_PROFILE) {
      const { setUnstampedClassifyScanProfile } = await import('../../src/world/activityRuntime.js');
      configureUnstampedScan = setUnstampedClassifyScanProfile;
      unstampedScan = { scans: 0, visits: 0, candidates: 0, fullFallbacks: 0 };
      configureUnstampedScan(unstampedScan);
    }
    if (SYSTEM_TAIL !== undefined) {
      const { getSimStepProfiler } = await import('../../src/core/simStepProfiler.js');
      profiler = getSimStepProfiler();
      profiler.reset();
      profiler.setSampleEvery(1);
      profiler.setEnabled(true);
      systemTail = createSystemTail(profiler, SYSTEM_TAIL_TICKS, lane.host.registry);
    }
    const maxTurns = proof.lastCommandTick + 1000;
    for (let turn = 0; turn < maxTurns && !['complete', 'interrupted'].includes(proof.status); turn++) {
      const beforeProfilerTick = profiler?.ticksMeasured;
      const cpuStart = cpuUsage();
      const reply = await send(1);
      const cpu = cpuUsage(cpuStart);
      const next = inputTape.readProgress();
      if (countRadiusQueries && !proof.start && next.start) spatialAtStart = radiusQueryStats(state);
      if (next.gameplaySamples > proof.gameplaySamples && reply.stepsExecuted === 1 && Number.isFinite(reply.stepsMs)) {
        stepTimes.push(reply.stepsMs);
        serviceCpuUs += cpu.user + cpu.system;
        systemTail?.record(next, reply.stepsMs, (cpu.user + cpu.system) / 1000, beforeProfilerTick);
      }
      proof = next;
    }
    const { start, comparison } = proof;
    const expectedSha256 = argv['expect-sha256'];
    const complete = proof.status === 'complete' && proof.appliedCommands === proof.totalCommands
      && comparison?.relativeTick === proof.lastCommandTick && Boolean(start?.sha256 && comparison?.sha256);
    const matches = expectedSha256 === undefined ? null : comparison?.sha256 === expectedSha256;
    const spatialAtEnd = countRadiusQueries && radiusQueryStats(state);
    const spatial = spatialAtStart && spatialAtEnd
      ? Object.fromEntries(Object.keys(spatialAtEnd).map(key => [key, spatialAtEnd[key] - spatialAtStart[key]]))
      : null;
    console.log(JSON.stringify({
      tapeSha256, seed: tape.seed, wave: tape.wave, mode: state.mode, phase: state.run?.phase, status: proof.status,
      gameplaySamples: proof.gameplaySamples, appliedCommands: proof.appliedCommands, totalCommands: proof.totalCommands,
      firstAuthorityTick: proof.firstAuthorityTick, lastAuthorityTick: proof.lastAuthorityTick, lastCommandTick: proof.lastCommandTick,
      startSha256: start?.sha256, sha256: comparison?.sha256, census: comparison?.census,
      liveEntities: comparison?.liveEntities, liveEnemyShips: comparison?.liveEnemyShips,
      stepMs: replayTimingSummary(stepTimes),
      serviceCpuMs: {
        clock: cpuUsage === process.threadCpuUsage ? 'thread' : 'process',
        samples: stepTimes.length,
        total: serviceCpuUs / 1000,
        mean: stepTimes.length ? serviceCpuUs / (1000 * stepTimes.length) : null,
      },
      ...(countRadiusQueries ? { spatial } : {}),
      ...(AUTHORITY_ZOOM !== undefined ? { authorityZoom: Number(AUTHORITY_ZOOM) } : {}),
      ...(CHECKPOINT_RANGE ? { checkpointRange: CHECKPOINT_RANGE, timingScored: false } : {}),
      ...(argv['input-samples'] === true || CHECKPOINT_RANGE ? { inputSamples: proof.samples } : {}),
      ...(systemTail ? { systemTail: systemTail.report() } : {}),
      ...(reinforcements ? { reinforcements } : {}),
      ...(unstampedScan ? { unstampedScan: { ...unstampedScan,
        timings: profiler.snapshot().systems.filter(row => row.id.startsWith('activity.')) } } : {}),
      ...(!complete ? { authorityTick: state.tick, flightStep: lane.flightStepDiagnostics(),
        screenStackLen: state.ui?.screenStack?.length } : {}),
      ...(matches !== null ? { expectedSha256, matches } : {}),
    }));
    if (!complete || matches === false) process.exitCode = 2;
  } finally {
    configureUnstampedScan?.(null);
    profiler?.setEnabled(false);
    shutdownLane(lane);
  }
}

function finite(value, fallback = 0) {
  return Number.isFinite(Number(value)) ? Number(value) : fallback;
}

function lifeRef(entity, birthTicks, tick) {
  if (!entity) return null;
  const entityId = finite(entity.id, -1);
  const birthGeneration = Number.isSafeInteger(entity.occupantGeneration) ? entity.occupantGeneration : 0;
  const key = `${entityId}:${birthGeneration}`;
  if (!birthTicks.has(key)) birthTicks.set(key, tick);
  return { entityId, birthGeneration, birthTick: birthTicks.get(key) };
}

function localAnchorToWorld(entity, local) {
  if (!entity || !entity.pos) return { x: 0, y: 0, z: 0 };
  if (!local || typeof local !== 'object') return { x: finite(entity.pos.x), y: finite(entity.pos.y), z: finite(entity.pos.z) };
  const lx = finite(local.x), ly = finite(local.y), lz = finite(local.z);
  const c = Math.cos(finite(entity.rot));
  const s = Math.sin(finite(entity.rot));
  return {
    x: finite(entity.pos.x) + c * lx - s * lz,
    y: finite(entity.pos.y) + ly,
    z: finite(entity.pos.z) + s * lx + c * lz,
  };
}

function keyEvent(type, code) {
  return { kind: 'domEvent', d: { type, code, key: code.replace(/^Key|^Digit/, '').toLowerCase(), pressed: type === 'keydown', repeat: false, timeStamp: Date.now() } };
}

function cameraFrame(player, zoom = 144, tiltDeg = 60, fov = 50) {
  const targetX = finite(player?.pos?.x);
  const targetY = finite(player?.pos?.y);
  const targetZ = finite(player?.pos?.z);
  const tilt = tiltDeg * Math.PI / 180;
  return {
    x: targetX,
    y: zoom * Math.sin(tilt),
    z: targetZ - zoom * Math.cos(tilt),
    targetX,
    targetY,
    targetZ,
    fov,
    zoom,
    tiltDeg,
    source: 'analytic-default-follow-no-renderer-camera',
  };
}

function pushBox(rows, x, y, z, w, h, d, color, yaw = 0) {
  rows.push([x, y, z, w, h, d, color, yaw]);
}

function foundryScene() {
  const DECK_Y = -62;
  const BAY = 84;
  const DECK_BAYS = 13;
  const DECK_SIZE = BAY * DECK_BAYS;
  const BELT_X = 142;
  const BELT_LENGTH = 314;
  const BELT_HEIGHT = 13;
  const CRATES_PER_BELT = 6;
  const CONVEYORS = [-1, 1].map((side) => ({ x: side * BELT_X, z: side * 25, yaw: Math.PI / 2, fit: BELT_LENGTH, y: DECK_Y, height: BELT_HEIGHT }));
  const RACKS = [
    { x: -193, z: -105, yaw: Math.PI / 2, fit: 76 },
    { x: 193, z: 104, yaw: Math.PI / 2, fit: 76 },
    { x: 123, z: -222, yaw: 0, fit: 91 },
    { x: -123, z: 222, yaw: 0, fit: 91 },
  ];
  const GANTRIES = [
    { x: -181, z: -226, yaw: 0, fit: 95 },
    { x: 181, z: 226, yaw: Math.PI, fit: 95 },
  ];
  const FURNACE = { x: 11, z: 112 };
  const WORK_LAMPS = [{ x: -102, z: 53 }, { x: 104, z: 43 }];

  const plateRows = [];
  const trimRows = [];
  const finishes = [0x454743, 0x494945, 0x464946, 0x484b48, 0x444644];
  const half = (DECK_BAYS - 1) / 2;
  for (let row = -half; row <= half; row++) {
    const stagger = row % 2 === 0 ? 0 : BAY / 2;
    for (let col = -half; col <= half; col++) {
      const x = col * BAY + stagger;
      const z = row * BAY;
      const finish = (Math.abs(row * 19 + col * 13) + col * col) % finishes.length;
      pushBox(plateRows, x, DECK_Y - 0.6, z, BAY - 1, 1.2, BAY - 1, finishes[finish]);
      if ((col - row * 2) % 5 === 0) {
        pushBox(trimRows, x - 23, DECK_Y + 0.15, z + 17, 14, 0.3, 27, 0x252b30);
        for (let slot = 0; slot < 5; slot++) pushBox(trimRows, x - 23, DECK_Y + 0.55, z + 7 + 5 * slot, 12, 0.5, 1.4, 0x555754);
      }
    }
  }
  for (const side of [-1, 1]) {
    for (const x of [97, 112, 171, 187]) pushBox(trimRows, side * x, DECK_Y + 0.8, 0, 1.6, 1.6, 780, 0x373a3a);
    for (let z = -378; z <= 378; z += 28) pushBox(trimRows, side * 95, DECK_Y + 0.12, z, 2.6, 0.24, 14, 0x806340);
  }

  const frameRows = [];
  const hotRows = [];
  const lampRows = [];
  for (const belt of CONVEYORS) {
    pushBox(frameRows, belt.x, DECK_Y + 9, belt.z, 25, 5, BELT_LENGTH, 0x262d30);
    for (const edge of [-1, 1]) {
      pushBox(frameRows, belt.x + edge * 13, DECK_Y + 10, belt.z, 2, 3, BELT_LENGTH, 0x79726a);
      for (let i = -3; i <= 3; i++) pushBox(frameRows, belt.x + edge * 11, DECK_Y + 4, belt.z + i * 43, 3.2, 8, 7, 0x323536);
    }
    for (let i = -22; i <= 22; i++) pushBox(trimRows, belt.x, DECK_Y + 12, belt.z + i * 6.8, 23, 1, 2.3, 0x595b58);
    for (const end of [-1, 1]) {
      const z = belt.z + end * BELT_LENGTH / 2;
      pushBox(frameRows, belt.x, DECK_Y + 9, z, 32, 18, 19, 0x414546);
      pushBox(frameRows, belt.x, DECK_Y + 18, z, 27, 0.5, 11, 0x8d6735);
    }
  }
  const { x, z } = FURNACE;
  pushBox(frameRows, x, DECK_Y + 2, z - 6, 63, 4, 57, 0x242929);
  pushBox(frameRows, x, DECK_Y + 13, z + 10, 51, 22, 31, 0x3d3330);
  pushBox(frameRows, x, DECK_Y + 25, z + 12, 49, 4, 29, 0x605149);
  pushBox(frameRows, x, DECK_Y + 6, z - 16, 49, 8, 24, 0x57453a);
  for (const side of [-1, 1]) {
    pushBox(frameRows, x + side * 21, DECK_Y + 17, z - 12, 8, 20, 17, 0x695040);
    pushBox(frameRows, x + side * 15, DECK_Y + 32, z + 15, 11, 13, 11, 0x383736);
  }
  pushBox(hotRows, x, DECK_Y + 15, z - 6, 33, 10, 1, 0xff8638);
  for (let i = -3; i <= 3; i++) {
    pushBox(frameRows, x + i * 4.5, DECK_Y + 13, z - 10, 1, 11, 2, 0x2c2521);
    pushBox(hotRows, x + i * 4.5, DECK_Y + 10.5, z - 16, 2.4, 0.75, 15, 0xff8638);
  }
  for (const lamp of WORK_LAMPS) {
    pushBox(frameRows, lamp.x, DECK_Y + 1, lamp.z, 8, 2, 8, 0x554d41);
    pushBox(frameRows, lamp.x, DECK_Y + 15, lamp.z, 2.2, 30, 2.2, 0x5d5350);
    pushBox(frameRows, lamp.x, DECK_Y + 30, lamp.z, 13, 4.2, 6, 0x4b4844);
    pushBox(lampRows, lamp.x, DECK_Y + 32.2, lamp.z, 8, 0.6, 2, 0xffd5a0);
  }
  pushBox(frameRows, -248, DECK_Y + 24, -316, 11, 48, 13, 0x4b4744);
  pushBox(frameRows, -214, DECK_Y + 49, -316, 78, 5, 14, 0x686258);
  pushBox(lampRows, -195, DECK_Y + 52, -316, 20, 1, 4, 0xffd5a0);

  const visualRows = [];
  const assets = {};
  const addStatic = (file, placements, extra = {}) => {
    const visual = staticGlbVisual(file);
    assets[visual.visualKey] = visual.manifest;
    for (const p of placements) {
      visualRows.push({
        visualKey: visual.visualKey,
        x: p.x, y: p.y ?? DECK_Y, z: p.z, rot: p.yaw || 0,
        fit: p.fit,
        ...(p.height ? { height: p.height } : {}),
        ...(p.beltX !== undefined ? { beltX: p.beltX, beltZ: p.beltZ, slot: p.slot } : {}),
        ...extra,
        ...(extra.motion && p.beltZ !== undefined ? { motion: { ...extra.motion, beltZ: p.beltZ } } : {}),
      });
    }
  };
  addStatic('places/place_conveyor_truss.glb', CONVEYORS);
  addStatic('places/place_container_rack.glb', RACKS);
  addStatic('places/place_maintenance_gantry.glb', GANTRIES);
  const cargoPlacements = [];
  for (const belt of CONVEYORS) {
    for (let i = 0; i < CRATES_PER_BELT; i++) cargoPlacements.push({ x: belt.x, z: 0, y: DECK_Y + BELT_HEIGHT, yaw: belt.yaw, fit: 19, beltX: belt.x, beltZ: belt.z, slot: i });
  }
  addStatic('places/place_cargo_pod_standard.glb', cargoPlacements, {
    motion: { kind: 'foundry-conveyor', length: BELT_LENGTH, speed: 11, slots: CRATES_PER_BELT },
  });

  return {
    arena: 'foundry',
    deckY: DECK_Y,
    deckSize: DECK_SIZE,
    blocks: [
      { kind: 'foundation-plane', rows: [[0, DECK_Y - 1.25, 0, DECK_SIZE, 0.1, DECK_SIZE, 0x252729, 0]] },
      { kind: 'steel-plates', rows: plateRows },
      { kind: 'machinery', rows: frameRows },
      { kind: 'trim', rows: trimRows },
      { kind: 'furnace-hot', rows: hotRows },
      { kind: 'lamp-lenses', rows: lampRows },
    ],
    scenery: visualRows,
    assets,
    lights: [
      { kind: 'point', x: FURNACE.x, y: DECK_Y + 15, z: FURNACE.z - 29, color: '#ff8439', intensity: 4200, range: 118 },
      ...WORK_LAMPS.map((lamp) => ({ kind: 'point', x: lamp.x, y: DECK_Y + 28, z: lamp.z, color: '#ffbc87', intensity: 2350, range: 107 })),
    ],
    environment: {
      keyOffset: { x: -195, y: 425, z: -316 },
      rig: { key: 1.55, rim: 0.66, fill: 0.52, ambient: 0.36 },
      note: 'IBL/bloom/selective-shadow parity is a recorded unsupported pass in this first Compatibility slice',
    },
  };
}

async function capture() {
  const lane = createSimHost();
  const inputTape = [];
  const birthTicks = new Map();
  const frames = [];
  const assets = {};
  const omissions = new Map();
  const cueBuckets = new Map();
  const cueSeen = new Set();
  let captureTickBase = 0;
  try {
    const send = await initLane(lane, { seed: SEED, systemProfile: false });
    const deepCapture = INPUT_ONLY && Number.isInteger(ROUND)
      && ROUND > SWARM_WAVE_MAX && ROUND <= SWARM_DEEP_WAVE_MAX;
    const startWave = deepCapture ? ROUND : swarmStartAtRound(String(ROUND)).startWave;
    const seed = INPUT_ONLY || argv.seed ? SEED : (swarmArcadeSeedFor(CRUCIBLE_ARENA_ID) || DEFAULT_SEED);
    await launchSwarm(send, swarmOptions(startWave, seed));
    const state = lane.host.state;
    for (let i = 0; i < 40; i++) { await new Promise((ok) => setImmediate(ok)); await send(1); }
    for (let i = 0; i < (INPUT_ONLY ? 960 : 240) && state.run && state.run.phase !== 'active'; i++) {
      await send(INPUT_ONLY ? 1 : 4);
    }
    if (state.run?.phase !== 'active') throw new Error(`round did not become active (phase=${state.run?.phase})`);
    captureTickBase = state.tick;
    const reinforcements = deepCapture ? observeDeepReinforcements(lane, startWave, () => captureTickBase) : [];
    let fourthReinforcementAt = null;

    const player = () => state.entities.get(state.playerId);
    const entityById = (id) => state.entities.get(id) || state.entityList?.find?.((e) => e && e.id === id) || null;
    const payloadLife = (payload, keys = ['id', 'entityId', 'targetId', 'actorId', 'ownerId']) => {
      for (const key of keys) {
        if (payload && payload[key] != null) {
          const entity = entityById(payload[key]);
          if (entity) return lifeRef(entity, birthTicks, state.tick);
        }
      }
      return null;
    };
    const addCue = (kind, payload = {}) => {
      const relTick = Math.max(0, state.tick - captureTickBase);
      const bucket = cueBuckets.get(relTick) || [];
      const life = payloadLife(payload);
      const posEntity = life && entityById(life.entityId);
      const cue = {
        kind,
        time: finite(state.simTime),
        tick: relTick,
        ...(life ? { life } : {}),
        ...(posEntity?.pos ? { x: finite(posEntity.pos.x), y: finite(posEntity.pos.y), z: finite(posEntity.pos.z) } : {}),
        detail: JSON.parse(JSON.stringify(payload, (key, value) => (
          typeof value === 'object' && value !== null && value.pos && value.vel ? { id: value.id, type: value.type } : value
        ))),
      };
      const signature = `${kind}:${relTick}:${JSON.stringify(cue.detail).slice(0, 240)}`;
      if (!cueSeen.has(signature)) {
        cueSeen.add(signature);
        bucket.push(cue);
        cueBuckets.set(relTick, bucket);
      }
    };
    if (!INPUT_ONLY) for (const type of [
      'entity:spawned', 'entity:destroyed', 'entity:killed', 'entity:retired',
      'projectile:hit', 'combat:fire', 'combat:damage', 'combat:collisionConsequence',
      'tether:attached', 'tether:latched', 'tether:released', 'tether:broke', 'tether:broken', 'tether:cut',
      'tether:whipImpact', 'massline:throw', 'massline:sweepImpact', 'massline:releaseValidated',
    ]) lane.host.bus.on(type, (payload) => addCue(type, payload));

    const aim = () => {
      const p0 = player();
      let best = null;
      let bestD = Infinity;
      for (const e of state.entityList) {
        if (!e || e.alive === false || e.type !== 'ship' || e.id === state.playerId || !e.pos || !p0?.pos) continue;
        if (e.team === p0.team) continue;
        const d = (e.pos.x - p0.pos.x) ** 2 + (e.pos.z - p0.pos.z) ** 2;
        if (d < bestD) { bestD = d; best = e; }
      }
      const p = best ? best.pos : (p0 && p0.pos) || { x: 0, z: 0 };
      return { kind: 'domEvent', d: { type: 'cursorProjection', x: p.x, z: p.z } };
    };
    const lineTarget = () => {
      const p0 = player();
      if (!p0?.pos) return null;
      let best = null;
      let bestD = Infinity;
      for (const e of state.entityList) {
        if (!e || e.alive === false || !e.pos || e.id === state.playerId) continue;
        const data = e.data || {};
        const latchable = data.masslineTetherable === true || data.tetherPayload === true || data.throwable === true
          || (e.type === 'container' && data.freightString);
        if (!latchable) continue;
        // Prefer ammunition-sized rocks/freight so the taught Line endpoint visibly moves
        // instead of pinning an immovable wall. A monolith remains legal fallback.
        const sizePenalty = e.type === 'asteroid' && e.radius >= 24 ? 100000 : 0;
        const d = (e.pos.x - p0.pos.x) ** 2 + (e.pos.z - p0.pos.z) ** 2 + sizePenalty;
        if (d < bestD) { bestD = d; best = e; }
      }
      return best;
    };
    const aimAt = (entity) => entity?.pos
      ? { kind: 'domEvent', d: { type: 'cursorProjection', x: entity.pos.x, z: entity.pos.z } }
      : aim();
    const keepAlive = () => {
      if (MORTAL) return;
      const p = player();
      if (!p) return;
      if (Number.isFinite(p.hullMax) && p.hull < p.hullMax) p.hull = p.hullMax;
      if (Number.isFinite(p.shieldMax) && p.shield < p.shieldMax * 0.5) p.shield = p.shieldMax;
    };
    const recordInput = (relTick, command) => inputTape.push({ tick: relTick, command: structuredClone(command) });

    const openingInputs = [keyEvent('keydown', 'KeyW'), { kind: 'domEvent', d: { type: 'mousedown', button: 0 } }];
    if (INPUT_ONLY) openingInputs[0].d.timeStamp = 0;
    await send(0, ...openingInputs);
    for (const command of openingInputs) recordInput(0, command);
    // Powers are deliberately outside this first bounded slice: the input tape must cover
    // flight, guns and the Line without expanding the visual matrix to field emitters/seeds.
    const total = WARM + STEPS;
    let capturedSteps = 0;
    for (let i = 0; i < total; i++) {
      const beat = Math.floor(i / 12);
      const sub = i % 12;
      const commands = [];
      const attachmentsNow = state.combat?.attachments?.byId || {};
      const playerNow = player();
      const lineActive = Object.values(attachmentsNow).some((row) => row && row.state === 'active'
        && row.ownerId === state.playerId);
      const lineWindow = i >= 180;
      const target = lineWindow ? lineTarget() : null;
      if (sub === 0 || sub === 6) commands.push(lineWindow && target ? aimAt(target) : aim());
      if (!lineActive && playerNow && i >= 180) {
        const latchCycle = (i - 180) % 150;
        if (latchCycle === 0) commands.push(keyEvent('keydown', 'KeyF'));
        if (latchCycle === 90) commands.push(keyEvent('keyup', 'KeyF'));
      } else if (lineActive && i === 520) {
        commands.push(keyEvent('keyup', 'KeyF'));
      }
      const turn = beat % 4 === 0 ? 'KeyA' : beat % 4 === 2 ? 'KeyD' : null;
      if (sub === 0) {
        if (turn) commands.push(keyEvent('keydown', turn));
      }
      if (sub === 6) {
        if (turn) commands.push(keyEvent('keyup', turn));
      }
      if (INPUT_ONLY) {
        if (state.run?.phase !== 'active' || state.run.wave !== startWave || playerNow?.alive === false) {
          throw new Error(`Mortal input capture left round ${startWave} after ${i} samples`
            + (deepCapture ? ` (reinforcements: ${JSON.stringify(reinforcements)})` : ''));
        }
        for (const command of commands) {
          if (command.d.timeStamp !== undefined) command.d.timeStamp = i * 1000 / 60;
          recordInput(i, command);
        }
      }
      keepAlive();
      await send(1, ...commands);
      if (INPUT_ONLY) {
        capturedSteps++;
        if (deepCapture && fourthReinforcementAt == null && reinforcements.at(-1)?.index === 3) {
          fourthReinforcementAt = reinforcements.at(-1).tapeTick;
        }
        if (fourthReinforcementAt != null && capturedSteps >= fourthReinforcementAt + 60) break;
        if (i % 60 === 59) await new Promise((ok) => setImmediate(ok));
        continue;
      }
      const outTick = Math.max(0, state.tick - captureTickBase);
      for (const command of commands) recordInput(outTick, command);
      if (i < WARM) continue;

      const draw = [];
      let shots = 0;
      let actors = 0;
      for (const entity of state.entityList || []) {
        if (!entity || entity.alive === false || !entity.pos) continue;
        const visual = resolveEntityVisual(entity);
        if (!visual) {
          const key = `${entity.type}:${entity.data?.roomKind || entity.data?.kind || ''}`;
          if (!omissions.has(key)) {
            console.error('first visual omission', key, JSON.stringify({
              id: entity.id, type: entity.type, radius: entity.radius,
              data: Object.fromEntries(Object.entries(entity.data || {}).filter(([, v]) => v == null || ['string','number','boolean'].includes(typeof v))),
            }));
          }
          omissions.set(key, (omissions.get(key) || 0) + 1);
          continue;
        }
        assets[visual.visualKey] = visual.manifest;
        const life = lifeRef(entity, birthTicks, state.tick);
        draw.push({
          entityId: life.entityId,
          birthGeneration: life.birthGeneration,
          birthTick: life.birthTick,
          visualKey: visual.visualKey,
          appearanceRevision: visual.appearanceRevision,
          type: entity.type,
          x: finite(entity.pos.x),
          y: finite(entity.pos.y),
          z: finite(entity.pos.z),
          vx: finite(entity.vel?.x),
          vz: finite(entity.vel?.z),
          rot: finite(entity.rot),
          bank: finite(entity.bank),
          pitch: finite(entity.pitch),
          scale: finite(entity.data?.visualScale, 1),
          radius: finite(entity.radius, 1),
        });
        if (entity.type === 'projectile') shots++;
        else actors++;
      }
      draw.sort((a, b) => a.entityId - b.entityId || a.birthGeneration - b.birthGeneration);

      const attachments = [];
      const byId = state.combat?.attachments?.byId || {};
      for (const [id, attachment] of Object.entries(byId)) {
        if (!attachment || attachment.state !== 'active') continue;
        const owner = entityById(attachment.ownerId);
        const target = entityById(attachment.targetId);
        if (!owner || !target) continue;
        const alife = lifeRef(owner, birthTicks, state.tick);
        const blife = lifeRef(target, birthTicks, state.tick);
        const ap = localAnchorToWorld(owner, attachment.sourceAnchorLocal);
        const bp = localAnchorToWorld(target, attachment.targetAnchorLocal);
        attachments.push({
          id: String(id),
          kind: attachment.defId || attachment.attachmentDefId || 'tether',
          state: attachment.state,
          restLength: finite(attachment.restLength),
          a: { life: alife, x: ap.x, y: ap.y, z: ap.z },
          b: { life: blife, x: bp.x, y: bp.y, z: bp.z },
        });
      }

      const relFrameTick = Math.max(0, state.tick - captureTickBase);
      frames.push({
        epoch: frames.length,
        commit: state.tick,
        tick: relFrameTick,
        simTime: finite(state.simTime),
        camera: cameraFrame(player()),
        draw,
        attachments,
        cues: cueBuckets.get(relFrameTick) || [],
      });
      cueBuckets.delete(relFrameTick);
      if (i % 60 === 59) await new Promise((ok) => setImmediate(ok));
    }

    if (INPUT_ONLY) {
      if (deepCapture && (reinforcements.length < 4 || !reinforcements.some(row => row.index === 3
        && row.lives.length === row.admitted
        && row.lives.every(life => Number.isSafeInteger(life.id)
          && Number.isSafeInteger(life.occupantGeneration) && life.occupantGeneration > 0)))) {
        throw new Error(`Deep round ${startWave} did not admit its fourth reinforcement: ${JSON.stringify(reinforcements)}`);
      }
      for (const code of ['KeyW', 'KeyA', 'KeyD', 'KeyF']) {
        const release = keyEvent('keyup', code);
        release.d.timeStamp = capturedSteps * 1000 / 60;
        recordInput(capturedSteps, release);
      }
      recordInput(capturedSteps, { kind: 'domEvent', d: { type: 'mouseup', button: 0 } });
      const tape = { schema: 'spaceface.reference-input-tape.v1', arenaId: CRUCIBLE_ARENA_ID,
        seed: SEED, wave: startWave, commands: inputTape };
      const tapeBytes = `${JSON.stringify(tape)}\n`;
      mkdirSync(dirname(OUT), { recursive: true });
      writeFileSync(OUT, tapeBytes);
      const summary = { out: OUT, seed: SEED, wave: startWave, captureTickBase,
        captureEndTick: state.tick, steps: capturedSteps, commands: inputTape.length, sha256: stableHash(inputTape),
        ...(deepCapture ? { tapeFileSha256: createHash('sha256').update(tapeBytes).digest('hex'), reinforcements } : null) };
      if (deepCapture) writeFileSync(`${OUT}.witness.json`, `${JSON.stringify(summary)}\n`);
      console.log(JSON.stringify(summary));
      return;
    }

    const scene = foundryScene();
    Object.assign(assets, scene.assets || {});

    let maxActors = 0;
    let maxShots = 0;
    for (const frame of frames) {
      let actorCount = 0;
      let shotCount = 0;
      for (const row of frame.draw) row.type === 'projectile' ? shotCount++ : actorCount++;
      maxActors = Math.max(maxActors, actorCount);
      maxShots = Math.max(maxShots, shotCount);
    }
    const inputTapeHash = stableHash(inputTape);
    const contentId = stableHash({ seed: SEED, round: ROUND, startWave, frames: frames.length, inputTapeHash }).slice(0, 24);
    const tape = {
      schema: TAPE_SCHEMA,
      generatedAt: new Date().toISOString(),
      capture: {
        producer: 'scripts/runtime-engine-comparison/capture-tape.mjs',
        interfaceVersion: CAPTURE_INTERFACE_VERSION,
        authority: 'createSimHost production step / Rapier dynamic backend',
        cameraSource: 'analytic default follow: headless authority has no renderer camera; lead capture interface must substitute the real camera pose',
        parityMismatches: [
          'headless capture camera is analytic, not the live renderer predictive/glide composition pose',
          'Godot Compatibility cannot carry Three.js selective bloom, exact energy-card shader, authored IBL, or renderer shadow pipeline in this slice',
        ],
      },
      metadata: {
        seed: SEED,
        arena: CRUCIBLE_ARENA_ID || 'foundry',
        startWave,
        quality: 'high',
        width: DEFAULT_WIDTH,
        height: DEFAULT_HEIGHT,
        actors: maxActors,
        contacts: frames.reduce((n, f) => n + f.cues.filter((c) => c.kind.includes('hit') || c.kind.includes('collision')).length, 0),
        shots: maxShots,
        census: { actors: maxActors, contacts: frames.reduce((n, f) => n + f.cues.filter((c) => c.kind.includes('hit') || c.kind.includes('collision')).length, 0), shots: maxShots },
        contentId,
        inputTapeHash,
        round: ROUND,
      },
      inputTape,
      assets,
      scene,
      frames,
      validation: {
        omissions: [...omissions.entries()].map(([kind, count]) => ({ kind, count })),
        releaseIndex: releaseAssetIndex(),
      },
    };
    const validation = validateTape(tape);
    tape.validation.schema = { ok: validation.ok, errors: validation.errors.slice(0, 100), warnings: validation.warnings.slice(0, 100) };
    mkdirSync(dirname(OUT), { recursive: true });
    writeFileSync(OUT, `${JSON.stringify(tape)}\n`);
    console.log(JSON.stringify({ out: OUT, valid: validation.ok, summary: summarizeTape(tape), omissions: tape.validation.omissions, errors: validation.errors.slice(0, 8), warnings: validation.warnings.slice(0, 8) }, null, 2));
    if (!validation.ok) process.exitCode = 2;
  } finally {
    shutdownLane(lane);
  }
}

if (REPLAY) await replayReference(REPLAY);
else await capture();
