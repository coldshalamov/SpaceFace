import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import { createWorkerRestartSession, installGameStartRecovery } from '../src/core/gameStartRecovery.js';
import { observeSimLaneReady, SIM_WORKER_UNAVAILABLE_CODE } from '../src/core/simLaneLaunchWait.js';
import { SimWorkerHost } from '../src/runtime/simWorkerChannel.js';
import { campaignFlight } from './helpers/campaignStore.mjs';
import { fnv1a } from '../src/save/checksum.js';

test('a failed wait releases its claim and a superseded failure cannot retry a second launch', async () => {
  const bus = createBus(), guard = createRunTransitionGuard();
  const stale = installGameStartRecovery(bus);
  installGameStartRecovery(bus, { guard, currentGeneration: () => guard.generation });
  stale();
  const waits = [], starts = [];
  bus.on('game:new', setup => {
    const token = guard.claimNewGame(setup);
    assert.ok(token);
    const ready = Promise.withResolvers();
    waits.push({ token, ready, setup });
    guard.bindWorkerWait(token, observeSimLaneReady({
      readyPromise: ready.promise, onReady: () => starts.push(token), onFail: assert.fail,
    }));
  });
  bus.on('game:exitToMenu', () => guard.begin('menu'));
  const setup = { starter: 'hitch', crucibleSetup: { arenaId: 'cryo', seed: 52 } };
  bus.emit('game:new', setup);
  const failure = { transitionGeneration: waits[0].token.generation, stage: 'entering-flight' };
  bus.emit('game:startFailed', failure);
  bus.emit('game:retryStart');
  assert.equal(waits.length, 2);
  assert.deepEqual(waits[1].setup, setup);
  assert.notEqual(waits[0].token.generation, waits[1].token.generation);
  bus.emit('game:startFailed', failure);
  bus.emit('game:retryStart');
  assert.equal(waits.length, 2);
  bus.emit('game:exitToMenu');
  for (const { ready } of waits) ready.resolve({ ok: true });
  await Promise.resolve();
  assert.deepEqual(starts, []);
  assert.equal(guard.commit(waits[1].token, assert.fail), false);
});

test('Retry during the worker wait carries the selected Continue into the next boot', () => {
  const bus = createBus();
  const checkpoints = [];
  installGameStartRecovery(bus, { workerRestart: {
    restart(checkpoint) { checkpoints.push(checkpoint); return true; },
  } });
  const load = { slot: 'quick', earlierAutosave: true };
  bus.emit('game:load', load);
  bus.emit('game:retryStart', { source: 'worker-wait' });
  assert.deepEqual(checkpoints, [{ load }]);
});

test('Back after a recovered Continue fails discards the tab checkpoint', () => {
  const bus = createBus(), tab = new Map();
  const view = { sessionStorage: {
    getItem: key => tab.get(key), setItem: (key, value) => tab.set(key, value), removeItem: key => tab.delete(key),
  }, setTimeout() {} };
  createWorkerRestartSession(view).restart({ load: { slot: 'quick', earlierAutosave: true } });
  const workerRestart = createWorkerRestartSession(view);
  installGameStartRecovery(bus, { workerRestart });
  bus.emit('game:load', workerRestart.pending.checkpoint.load);
  bus.emit('game:startFailed', { code: 'SAVE_LOAD_FAILED' });
  bus.emit('game:exitToMenu');
  assert.equal(createWorkerRestartSession(view).pending, null);
});

test('dead lane retries preserve the selected setup in the tab and Back cancels a queued restart', () => {
  const bus = createBus(), tab = new Map();
  let restart, reloads = 0, launches = 0;
  const view = {
    sessionStorage: {
      getItem: key => tab.get(key), setItem: (key, value) => tab.set(key, value),
      removeItem: key => tab.delete(key),
    },
    location: { reload() { reloads++; } }, setTimeout(fn) { restart = fn; },
  };
  const workerRestart = createWorkerRestartSession(view);
  installGameStartRecovery(bus, { workerRestart });
  bus.on('game:new', () => { launches++; });
  const setup = { starter: 'wasp', crucibleSetup: { arenaId: 'cryo', seed: 51 } };
  bus.emit('game:new', setup);
  setup.crucibleSetup.seed = 99;
  observeSimLaneReady({
    isClosed: () => true, onReady: assert.fail,
    onFail: () => bus.emit('game:startFailed', { code: SIM_WORKER_UNAVAILABLE_CODE }),
  });
  bus.emit('game:retryStart');
  bus.emit('game:retryStart');
  assert.equal(launches, 1, 'no re-entry on the dead lane');
  assert.deepEqual(createWorkerRestartSession(view).pending.checkpoint.newGame,
    { starter: 'wasp', crucibleSetup: { arenaId: 'cryo', seed: 51 } });
  bus.emit('game:exitToMenu');
  restart();
  assert.equal(reloads, 0);
  assert.equal(createWorkerRestartSession(view).pending, null);
});

test('a throwing tab reload after Retry fails once and leaves no checkpoint for the next cold open', () => {
  const bus = createBus(), tab = new Map(), timers = [];
  const boom = new Error('reload blocked');
  let reloads = 0;
  const view = {
    sessionStorage: {
      getItem: key => tab.get(key) ?? null, setItem: (key, value) => tab.set(key, value),
      removeItem: key => tab.delete(key),
    },
    location: { reload() { reloads++; throw boom; } },
    setTimeout(fn) { timers.push(fn); return timers.length; },
    clearTimeout() {},
  };
  const workerRestart = createWorkerRestartSession(view);
  installGameStartRecovery(bus, { workerRestart });
  const launches = [], failures = [];
  bus.on('game:new', (payload) => launches.push(payload));
  bus.on('game:startFailed', (payload) => failures.push(payload));
  const setup = { starter: 'wasp', crucibleSetup: { arenaId: 'cryo', seed: 51 } };
  bus.emit('game:new', setup);
  setup.crucibleSetup.seed = 99;
  bus.emit('game:startFailed', { code: SIM_WORKER_UNAVAILABLE_CODE, error: 'lane died' });
  failures.length = 0;
  bus.emit('game:retryStart');
  assert.equal(launches.length, 1, 'the fallback does not replay the launch on the dead lane');
  assert.deepEqual(failures, [], 'an accepted tab restart reports no failure yet');
  assert.equal(workerRestart.reloading, true);
  assert.deepEqual(createWorkerRestartSession(view).pending, {
    attempts: 1,
    checkpoint: { newGame: { starter: 'wasp', crucibleSetup: { arenaId: 'cryo', seed: 51 } } },
  }, 'the scheduled checkpoint carries the original selected options');
  timers.at(-1)();
  assert.equal(reloads, 1);
  assert.equal(workerRestart.reloading, false);
  assert.equal(tab.size, 0, 'the just-scheduled record is discarded before failure is reported');
  assert.equal(createWorkerRestartSession(view).pending, null,
    'no abandoned checkpoint silently starts on the next cold open');
  assert.equal(failures.length, 1, 'exactly one terminal failure reaches the bus');
  assert.equal(failures[0].code, SIM_WORKER_UNAVAILABLE_CODE);
  assert.equal(failures[0].retryable, false);
  assert.equal(failures[0].error, boom, 'the failure carries the actual reload error');
  assert.equal(failures[0].text,
    'SpaceFace could not restart this flight. Go back to the menu and launch again.');
  assert.equal(launches.length, 1);
  bus.emit('game:retryStart');
  assert.equal(timers.length, 1, 'the non-retryable failure cannot schedule a second restart');
  assert.equal(failures.length, 1);
  assert.equal(reloads, 1);
});

test('a throwing tab reload discards only its own record and preserves the consumed budget in memory', () => {
  const tab = new Map(), timers = [];
  const boom = new Error('reload blocked');
  let reloads = 0;
  const view = {
    sessionStorage: {
      getItem: key => tab.get(key) ?? null, setItem: (key, value) => tab.set(key, value),
      removeItem: key => tab.delete(key),
    },
    location: { reload() { reloads++; throw boom; } },
    setTimeout(fn) { timers.push(fn); return timers.length; },
    clearTimeout() {},
  };
  // A first document consumes attempt 1 and persists it; this session is the cold open after it.
  createWorkerRestartSession(view).restart({ load: { slot: 'quick' } });
  const session = createWorkerRestartSession(view);
  assert.deepEqual(session.pending, { attempts: 1, checkpoint: { load: { slot: 'quick' } } });
  const checkpoint = { newGame: { starter: 'wasp', crucibleSetup: { arenaId: 'cryo', seed: 51 } } };
  const errors = [];
  assert.equal(session.restart(checkpoint, (error) => errors.push(error)), true);
  assert.deepEqual(createWorkerRestartSession(view).pending, { attempts: 2, checkpoint });
  timers.at(-1)();
  assert.equal(reloads, 1);
  assert.deepEqual(errors, [boom]);
  assert.equal(session.reloading, false);
  assert.equal(tab.size, 0, 'the failed attempt-2 record is gone from storage');
  assert.equal(createWorkerRestartSession(view).pending, null);
  assert.deepEqual(session.pending, { attempts: 1, checkpoint: { load: { slot: 'quick' } } },
    'the preexisting consumed budget survives in memory, distinct from the discarded record');
  // A later schedule from this document therefore spends attempt 2 again, never a reset attempt 1.
  const nextCheckpoint = { load: { slot: 'manual-2' } };
  assert.equal(session.restart(nextCheckpoint, () => {}), true);
  assert.deepEqual(createWorkerRestartSession(view).pending,
    { attempts: 2, checkpoint: nextCheckpoint });
});

test('an unschedulable restart timer discards its just-stored record and returns false for one caller report', () => {
  const tab = new Map();
  const storage = {
    getItem: key => tab.get(key) ?? null, setItem: (key, value) => tab.set(key, value),
    removeItem: key => tab.delete(key),
  };
  createWorkerRestartSession({
    sessionStorage: storage, setTimeout() {}, location: { reload() {} },
  }).restart({ load: { slot: 'quick' } });
  const boom = new Error('timer unavailable');
  const view = {
    sessionStorage: storage,
    setTimeout() { throw boom; },
    location: { reload() { assert.fail('an unschedulable restart must not reload'); } },
  };
  const session = createWorkerRestartSession(view);
  assert.deepEqual(session.pending, { attempts: 1, checkpoint: { load: { slot: 'quick' } } });
  const errors = [];
  assert.equal(session.restart({ load: { slot: 'manual-2' } }, (error) => errors.push(error)), false);
  assert.deepEqual(errors, [], 'the synchronous caller reports the false return; the callback is not also called');
  assert.equal(session.reloading, false);
  assert.equal(tab.size, 0, 'the attempted record does not survive for a cold open');
  assert.equal(createWorkerRestartSession(view).pending, null);
  assert.deepEqual(session.pending, { attempts: 1, checkpoint: { load: { slot: 'quick' } } },
    'the consumed budget is preserved in memory on this path too');
});

test('a failed reload never discards a newer attempt record owned by another session', () => {
  const tab = new Map(), timers = [];
  const boom = new Error('reload blocked');
  let reloads = 0;
  const view = {
    sessionStorage: {
      getItem: key => tab.get(key) ?? null, setItem: (key, value) => tab.set(key, value),
      removeItem: key => tab.delete(key),
    },
    location: {
      reload() { reloads++; if (reloads === 1) throw boom; },
    },
    setTimeout(fn) { timers.push(fn); return timers.length; },
    clearTimeout() {},
  };
  const first = createWorkerRestartSession(view);
  const firstErrors = [];
  assert.equal(first.restart({ load: { slot: 'quick' } }, (error) => firstErrors.push(error)), true);
  const second = createWorkerRestartSession(view);
  assert.deepEqual(second.pending, { attempts: 1, checkpoint: { load: { slot: 'quick' } } });
  const secondErrors = [];
  assert.equal(second.restart({ load: { slot: 'manual-2' } }, (error) => secondErrors.push(error)), true);
  assert.deepEqual(createWorkerRestartSession(view).pending,
    { attempts: 2, checkpoint: { load: { slot: 'manual-2' } } });
  timers[0]();
  assert.deepEqual(firstErrors, [boom]);
  assert.equal(first.reloading, false);
  assert.equal(first.pending, null, 'the first session had no preexisting budget to preserve');
  assert.deepEqual(createWorkerRestartSession(view).pending,
    { attempts: 2, checkpoint: { load: { slot: 'manual-2' } } },
    'identity comparison leaves the newer attempt record untouched');
  timers[1]();
  assert.equal(reloads, 2);
  assert.deepEqual(secondErrors, []);
  assert.deepEqual(createWorkerRestartSession(view).pending,
    { attempts: 2, checkpoint: { load: { slot: 'manual-2' } } },
    'a successful reload still persists its checkpoint');
});

test('LIFE-34: racing Continue, Back and retry share one pending attempt slot and stale ready settles nothing', () => {
  const guard = createRunTransitionGuard();
  const host = new SimWorkerHost(null);
  const adapters = [];
  const channelFactory = () => {
    const adapter = {
      terminated: false, messageHandler: null,
      post() {}, onMessage(handler) { adapter.messageHandler = handler; return () => {}; },
      onError() { return () => {}; }, terminate() { adapter.terminated = true; },
    };
    adapters.push(adapter);
    return adapter;
  };

  // Continue stages the first candidate under the first load generation.
  const continueToken = guard.begin('load');
  const first = host.stageCandidate({ channelFactory }, 'continue');
  assert.equal(host.pendingAttempt.attemptId, 1);
  assert.equal(first.attemptId, 1, 'attempt ids count host attempts, not guard generations');

  // Back releases the candidate; its late ready can never settle the retry.
  guard.begin('menu');
  host.dispose();
  assert.equal(adapters[0].terminated, true, 'Back terminates the staged candidate');
  assert.equal(host.pendingAttempt, null);
  first.receive({ kind: 'ready', seq: 'sim-init-title' });
  assert.equal(first.simInitReadyResult(), null, 'an obsolete ready is dropped with its incarnation');

  // Retry mints the next monotonic attempt on the same slot.
  const retryToken = guard.begin('load');
  const second = host.stageCandidate({ channelFactory }, 'retry');
  assert.equal(host.pendingAttempt.attemptId, 2);
  assert.equal(second.attemptId, 2);
  assert.equal(retryToken.generation, 3, 'Back consumed a guard generation the attempt counter never sees');
  assert.notEqual(second.attemptId, retryToken.generation,
    'the retry attempt stays distinct from its run generation');
  assert.ok(guard.isCurrent(retryToken));
  assert.equal(guard.isCurrent(continueToken), false);
  host.dispose();
  assert.equal(adapters[1].terminated, true);
});

test('LIFE-34B: a pin refusal fails the attempt without opening restore; the successor attempt loads the moved revision', async t => {
  const { save, state, events, store } = await campaignFlight(t);
  state.player.credits = state.economy.credits = 3131;
  assert.equal(await save.saveAsync('quick'), true);
  const campaignId = save._campaignId;
  const handle = store.campaign(campaignId);
  const env2 = JSON.parse(new TextDecoder().decode((await handle.read('quick')).payload));
  assert.equal(typeof env2.data.player.credits, 'number');
  env2.data.player.credits = 6464;
  env2.checksum = fnv1a(JSON.stringify(env2.data));
  const header2 = { kind: 'campaign', campaignId, gameVersion: 'test', schema: env2.version,
    savedAt: env2.savedAt, playtime: env2.playtimeS || 0, generation: 2, card: { name: 'Pilot' } };

  // Continue opens on generation 1; an autosave moves the slot to 2 before
  // restore. The refusal supersedes cleanly: no restore sequence opens, the
  // live world is untouched, and Back/retry owns the next attempt.
  state.player.credits = state.economy.credits = 9999;
  events.length = 0;
  const entitiesBefore = state.entities;
  const seqBefore = save._restoreSequence;
  const originalList = save.listSlots;
  let injected = false;
  save.listSlots = async function (...args) {
    const cards = await originalList.apply(this, args);
    if (!injected) {
      injected = true;
      await handle.write('quick', header2, new TextEncoder().encode(JSON.stringify(env2)));
    }
    return cards;
  };
  t.after(() => { delete save.listSlots; });
  assert.equal(await save.loadAsync('latest'), false);
  assert.equal(injected, true);
  assert.equal(events.filter(e => e.name === 'save:loaded').length, 0);
  assert.equal(events.filter(e => e.name === 'save:error').at(-1)?.payload.reason, 'save_changed');
  assert.equal(save._restoreSequence, seqBefore, 'refusal never opens a restore session');
  assert.equal(state.entities, entitiesBefore);
  assert.equal(state.player.credits, 9999);

  delete save.listSlots;
  events.length = 0;
  assert.equal(await save.loadAsync('latest'), true, 'the successor attempt is absorbed cleanly');
  assert.equal(events.filter(e => e.name === 'save:loaded').at(-1)?.payload.restoredEconomy?.credits, 6464);
});

test('Back cancellation leaves no timer able to resurrect the discarded checkpoint', () => {
  const tab = new Map(), timers = [];
  let reloads = 0;
  const view = {
    sessionStorage: {
      getItem: key => tab.get(key) ?? null, setItem: (key, value) => tab.set(key, value),
      removeItem: key => tab.delete(key),
    },
    location: { reload() { reloads++; } },
    setTimeout(fn) { timers.push(fn); return timers.length; },
    clearTimeout() {},
  };
  const session = createWorkerRestartSession(view);
  assert.equal(session.restart({ load: { slot: 'quick' } },
    () => assert.fail('a cancelled reload must not report an error')), true);
  assert.equal(session.reloading, true);
  session.cancelReload();
  assert.equal(session.reloading, false);
  assert.equal(session.pending, null);
  assert.equal(tab.size, 0);
  timers[0]();
  assert.equal(reloads, 0, 'the queued timer does not reload after Back');
  assert.equal(tab.size, 0, 'the queued timer does not resurrect a stored checkpoint');
  assert.equal(createWorkerRestartSession(view).pending, null);
});

test('LIFE-35: Back revokes the candidate before late success and preserves the live frame, save and lease', t => {
  const guard = createRunTransitionGuard(), host = new SimWorkerHost(), bus = createBus();
  const channelFactory = () => ({ post() {}, onMessage() {}, onError() {}, terminate() {} });
  const live = host.start({ channelFactory });
  const state = { world: { sector: 'home' }, save: { slot: 'quick' }, entities: new Map() };
  const { world, save, entities } = state;
  const frame = Object.freeze({ tick: 45 });
  let frozen = false, attempts = 0;
  const owner = { commit() { return true; }, cancel() { attempts++; } };
  live.attachPlayerAttempt(owner);
  assert.ok(live.commitPlayerAttempt());
  const facade = host.adopt({}, () => ({
    incarnation: live.incarnation, journal: {}, close: () => live.terminate(),
    runner: { isClosed: () => live.closed, frame: () => frame,
      freezeForCandidate() { frozen = true; }, resumeFromCandidate() { frozen = false; } },
  }));
  t.after(() => host.dispose());
  const token = guard.begin('load');
  const next = host.stageCandidate({ channelFactory }, 'continue');
  const late = () => guard.commit(token, () => assert.fail('late completion'));
  next.onMessage(late);
  let started = 0;
  bus.on('session:started', () => started++);
  bus.on('game:exitToMenu', () => guard.begin('menu'));
  assert.ok(host.bindRun(guard, token, { channel: next, state, bus, kind: 'continue', source: 'quick',
    candidate: { lane: { incarnation: next.incarnation, runner: { isClosed: () => next.closed } } },
    readWorld: () => assert.fail('abandoned candidate cannot touch the projection'),
  }));
  assert.ok(frozen);
  bus.emit('game:exitToMenu');
  next.receive({ kind: 'ready' });
  assert.equal(late(), false);
  assert.equal(started, 0);
  assert.ok(next.terminated);
  assert.equal(host.current, live);
  assert.equal(host.pendingAttempt, null);
  assert.equal(frozen, false);
  assert.equal(facade.runner.frame(), frame);
  assert.equal(state.world, world);
  assert.equal(state.entities, entities);
  assert.equal(state.save, save);
  assert.equal(Atomics.load(live.writeOwner, 0), BigInt(live.attemptId));
  assert.equal(live.playerAttempt, owner);
  assert.equal(live.playerCommitted, true);
  assert.equal(attempts, 0);
});
