import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createWorkerRestartSession } from '../src/core/gameStartRecovery.js';
import { laneRpc } from '../src/core/simLaneCommands.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import {
  CRUCIBLE_RESUME_STORAGE_KEY, loadCrucibleMeta, swarmResumeFor, useCrucibleMetaStorage,
} from '../src/systems/survivalRecords.js';
import { presentWorkerRestartFailure } from '../src/ui/bootStartupFailure.js';
import { requestCrucibleRun, swarmPlaySetup, swarmResumeSetup } from '../src/ui/crucibleLaunch.js';
import { createLeanWorkerHarness } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { benchStop } from './helpers/bench-stop.mjs';

// Import the runtime as the title chunk does, leaving the browser boot to its caller.
globalThis.__SF_TITLE_HANDOFF__ = true;
const runtime = await import('../src/main.js').finally(() => { delete globalThis.__SF_TITLE_HANDOFF__; });

test('worker recovery without a saved Swarm round starts Round 1 armed', async (t) => {
  const seed = 4242;
  const launchBus = createBus();
  let opts;
  launchBus.on('game:new', (intent) => { opts = intent; });
  const setup = swarmPlaySetup({ seed, arenaId: 'helios_core', hullId: 'ship_hornet' });
  assert.ok(requestCrucibleRun(launchBus, setup));
  const lost = await bootSimHost({ seed, boot: { kind: 'swarm', opts } });
  let checkpoint;
  try {
    await lost.enterFlight();
    assert.equal(lost.state.run.phase, 'active', 'the ordinary quick launch is already fighting');
    assert.equal(lost.state.run.wave, 1);
    assert.equal(swarmResumeFor(loadCrucibleMeta()), null, 'the first round has no saved checkpoint');
    checkpoint = runtime.workerRecoveryCheckpoint(lost.state, 'auto');
  } finally {
    lost.dispose();
  }

  const storage = new Map();
  const view = {
    sessionStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    setTimeout(callback) { callback(); },
    location: { reload() {} },
  };
  presentWorkerRestartFailure({
    presenter: { setReconnecting() {}, show() { assert.fail('the worker has a restart available'); } },
    session: createWorkerRestartSession(view),
    failure: new Error('test worker failure'),
    checkpoint,
  });
  const restarted = createWorkerRestartSession(view);
  assert.equal(restarted.pending?.checkpoint?.swarmSeed, seed);
  assert.equal(restarted.pending.checkpoint.slot, undefined, 'Swarm recovery never loads an Adventure save');
  opts = null;
  assert.ok(await runtime.requestSwarmWorkerRestart(launchBus, restarted.pending.checkpoint, () => true));
  assert.ok(opts, 'the public New Game intent starts the replacement worker’s run');
  const next = await bootSimHost({ seed, boot: { kind: 'swarm', opts } });
  t.after(() => next.dispose());
  assert.equal(next.state.run.seed, seed);
  assert.equal(next.state.run.phase, 'active');
  assert.equal(next.state.run.wave, 1);
  assert.ok(next.state.entities.get(next.state.playerId).data.weapons.length);
  const planned = [];
  next.bus.on('run:wavePlanned', ({ wave }) => planned.push(wave));
  await next.enterFlight({ steps: 10 });
  assert.deepEqual(planned, [], 'flight admission never spawns a duplicate pack');
});

test('a failure before the Swarm boot reply can recover the accepted launch', async (t) => {
  const seed = 4243;
  const bus = createBus();
  const state = createGameState(seed);
  const posts = [];
  let receive;
  const lane = createSimLaneRuntime({
    state, bus, registry: {}, flags: { lane: 'worker', warnings: [], sab: false },
    channelFactory: () => ({
      post(message) { posts.push(message); },
      onMessage(handler) { receive = handler; },
      terminate() {},
    }),
  });
  t.after(() => lane.close());
  const init = posts[0];
  const lean = createLeanWorkerHarness({ init, host: null });
  receive({ kind: 'ready', seq: init.seq, leanTransport: lean.ready });
  await lane.readyPromise;

  let started;
  let checkpoint;
  bus.once('game:new', (opts) => {
    bus.once('sim:laneFailed', () => {
      checkpoint = runtime.workerRecoveryCheckpoint(state, null, opts.crucibleSetup);
    });
    started = assert.rejects(laneRpc('newGameBoot', { opts }), /before boot reply/);
  });
  const setup = swarmPlaySetup({ seed, arenaId: 'helios_core', hullId: 'ship_hornet' });
  assert.ok(requestCrucibleRun(bus, { ...setup, swarmThreats: ['draftless'] }));
  receive({ kind: 'error', message: 'before boot reply' });
  await started;
  assert.equal(state.mode, 'menu', 'the worker never published its new run');
  assert.equal(checkpoint?.swarmSeed, seed);

  let recovered;
  bus.once('game:new', (opts) => { recovered = opts.crucibleSetup; });
  assert.ok(await runtime.requestSwarmWorkerRestart(bus, checkpoint, () => true));
  assert.equal(recovered.survivalSetup.wave, 1);
  assert.equal(recovered.survivalSetup.hullId, 'ship_hornet');
  assert.deepEqual(recovered.swarmThreats, ['draftless']);
});

test('worker recovery at the menu still carries a load slot already in flight', () => {
  const state = createGameState(47);
  assert.equal(state.mode, 'menu');
  // Continue pressed but loading mode has not landed yet: the slot the player
  // picked must survive into the checkpoint, not strand them at the title.
  assert.deepEqual(runtime.workerRecoveryCheckpoint(state, 'manual-2'), { slot: 'manual-2' });
  assert.equal(runtime.workerRecoveryCheckpoint(state, null), null, 'no slot still recovers nothing at the idle title');
});

/** A run that saved its place at the break after round 10 and is flying round 11. */
function inSavedRound(t) {
  const bag = new Map();
  useCrucibleMetaStorage({
    getItem: (key) => bag.get(key) ?? null, setItem: (key, value) => { bag.set(key, String(value)); },
    removeItem: (key) => { bag.delete(key); },
  });
  t.after(() => useCrucibleMetaStorage(null));
  const { state, bus, tick } = benchStop(t, 10);
  bus.emit('run:refitCloseRequested', {});
  for (let i = 0; i < 5 && state.run.phase === 'refit'; i += 1) tick();
  return {
    state, bus, bag,
    kept: () => loadCrucibleMeta().scrap.earned,
    saved: () => swarmResumeFor(loadCrucibleMeta()),
    edit(change) {
      const slot = JSON.parse(bag.get(CRUCIBLE_RESUME_STORAGE_KEY));
      change(slot.data);
      bag.set(CRUCIBLE_RESUME_STORAGE_KEY, JSON.stringify(slot));
    },
  };
}

/** What the reloaded page launches from a checkpoint that went through tab storage. */
async function relaunch(checkpoint) {
  const page = createBus();
  let opts = null;
  page.on('game:new', (intent) => { opts = structuredClone(intent); });
  assert.ok(await runtime.requestSwarmWorkerRestart(page, JSON.parse(JSON.stringify(checkpoint)), () => true));
  return opts;
}

async function fly(t, opts) {
  const host = await bootSimHost({ seed: opts.crucibleSetup.survivalSetup.seed, boot: { kind: 'swarm', opts } });
  t.after(() => host.dispose());
  return host;
}

test('a crash in a saved Swarm round comes back to that round and the run is paid once', async (t) => {
  const run = inSavedRound(t);
  const { scrapEarned, swarmPurse } = run.state.run.telemetry;
  run.bus.emit('run:awardRequested', { credits: 500, reason: 'kill' }); // half a round, lost with the worker
  const saved = run.saved();
  assert.equal(saved.wave, 11);

  const opts = await relaunch(runtime.workerRecoveryCheckpoint(run.state, 'auto'));
  const page = createBus();
  let door;
  page.on('game:new', (intent) => { door = structuredClone(intent); });
  assert.ok(requestCrucibleRun(page, swarmResumeSetup(saved), 'swarm'));
  assert.deepEqual(opts, door, 'the launch is the one Resume on the door makes');

  const next = await fly(t, opts);
  assert.equal(run.kept(), 0, 'coming back pays nothing');
  assert.equal(next.state.run.telemetry.startWave, 11);
  assert.equal(next.state.run.credits, saved.run.credits);
  assert.equal(next.state.run.telemetry.scrapEarned, scrapEarned);
  assert.equal(next.state.run.telemetry.swarmPurse, swarmPurse);
  for (let i = 0; i < 2; i += 1) next.bus.emit('run:endRequested', { outcome: 'defeat', reason: 'player_death' });
  assert.equal(run.kept(), scrapEarned);
  assert.equal(run.saved(), null);
  assert.equal((await relaunch(runtime.workerRecoveryCheckpoint(run.state, null))).crucibleSetup.swarmResume, undefined,
    'a run that has been paid is over');
});

test('a drill and a plain run stay what they were when a crash brings them back', async (t) => {
  const run = inSavedRound(t);
  run.edit((slot) => { slot.practice = true; slot.run.telemetry.plainShip = true; });
  const next = await fly(t, await relaunch(runtime.workerRecoveryCheckpoint(run.state, null)));
  assert.equal(next.state.run.telemetry.startWave, 11);
  assert.equal(next.state.run.practice, true);
  assert.equal(next.state.run.telemetry.plainShip, true);
  assert.equal(next.state.run.telemetry.upgrades, undefined);
  next.bus.emit('run:endRequested', { outcome: 'defeat', reason: 'player_death' });
  assert.equal(run.kept(), 0);
});

test('a crash never flies another run\'s saved copy, or one that cannot be rebuilt', async (t) => {
  const run = inSavedRound(t);
  const { scrapEarned } = run.state.run.telemetry;
  const { seed, arenaId } = run.state.run;
  const starts = async (checkpoint) => (await relaunch(checkpoint)).crucibleSetup;
  // The same room gives a new run the same seed; the worker died before that run began.
  const launch = runtime.workerRecoveryCheckpoint(run.state, null,
    { survivalSetup: { seed, arenaId, hullId: 'ship_hornet' } });
  const fresh = await relaunch(launch);
  assert.equal(fresh.crucibleSetup.swarmResume, undefined);
  assert.equal(fresh.crucibleSetup.survivalSetup.wave, 1);
  // A launch that was itself a Resume does come back to it.
  const resumed = runtime.workerRecoveryCheckpoint(run.state, null,
    { survivalSetup: { seed, arenaId, hullId: 'ship_hornet' }, swarmResume: run.saved() });
  assert.equal((await starts(resumed)).swarmResume.wave, 11);

  const checkpoint = runtime.workerRecoveryCheckpoint(run.state, null);
  run.edit((slot) => { slot.ship.defId = 'ship_that_was_removed'; });
  const rebuilt = await starts(checkpoint);
  assert.equal(rebuilt.swarmResume, undefined);
  assert.equal(rebuilt.survivalSetup.wave, 1);

  const next = await fly(t, fresh);
  assert.equal(next.state.run.wave, 1);
  assert.equal(run.kept(), scrapEarned, 'the run it replaces is paid');
});

test('a saved round that keeps crashing uses up the two restarts, and getting past it renews them', (t) => {
  const run = inSavedRound(t);
  const store = new Map();
  const view = {
    sessionStorage: {
      getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value),
      removeItem: (key) => store.delete(key),
    },
    setTimeout(callback) { callback(); },
    location: { reload() {} },
  };
  const now = () => runtime.workerRecoveryCheckpoint(run.state, null);
  let session = createWorkerRestartSession(view);
  // Crash, reload, and the flight is back on screen before it crashes again.
  const crash = () => {
    if (!session.restart(now())) return false;
    session = createWorkerRestartSession(view);
    session.landed(now().savedRound);
    assert.equal(session.pending, null);
    assert.equal(store.size, 0, 'a reload by the player is not a recovery');
    return true;
  };
  assert.deepEqual([crash(), crash(), crash()], [true, true, false]);

  run.edit((slot) => { slot.wave = 12; slot.run.wave = 11; });
  assert.deepEqual([crash(), crash(), crash()], [true, true, false], 'the next round has its own two');
});
