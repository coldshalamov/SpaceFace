import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createWorkerRestartSession } from '../src/core/gameStartRecovery.js';
import { laneRpc } from '../src/core/simLaneCommands.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { loadCrucibleMeta, swarmResumeFor } from '../src/systems/survivalRecords.js';
import { presentWorkerRestartFailure } from '../src/ui/bootStartupFailure.js';
import { requestCrucibleRun, swarmPlaySetup } from '../src/ui/crucibleLaunch.js';
import { createLeanWorkerHarness } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';

// Import the runtime as the title chunk does, leaving the browser boot to its caller.
globalThis.__SF_TITLE_HANDOFF__ = true;
const runtime = await import('../src/main.js').finally(() => { delete globalThis.__SF_TITLE_HANDOFF__; });

test('worker recovery without a saved Swarm round opens the armory before fighting Round 1', async (t) => {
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
  assert.equal(next.state.run.phase, 'draft', 'the opening armory takes input before combat');
  assert.equal(next.state.run.wave, 0);
  assert.ok(next.state.survivalDraftPublic?.offers?.length);

  const planned = [];
  next.bus.on('run:wavePlanned', ({ wave }) => planned.push(wave));
  await next.send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: null } });
  await next.enterFlight({ steps: 10 });
  assert.deepEqual(planned, [1]);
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
  assert.equal(recovered.swarmThreats, undefined, 'Draftless cannot suppress the recovery armory');
});

test('worker recovery at the menu still carries a load slot already in flight', () => {
  const state = createGameState(47);
  assert.equal(state.mode, 'menu');
  // Continue pressed but loading mode has not landed yet: the slot the player
  // picked must survive into the checkpoint, not strand them at the title.
  assert.deepEqual(runtime.workerRecoveryCheckpoint(state, 'manual-2'), { slot: 'manual-2' });
  assert.equal(runtime.workerRecoveryCheckpoint(state, null), null, 'no slot still recovers nothing at the idle title');
});
