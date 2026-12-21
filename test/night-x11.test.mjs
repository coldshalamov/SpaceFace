// X11 — start and leave races. Deterministic deferred interleavings for:
// (1) overlapping new-game claims, (2) cancelled boot settling late,
// (3) leave while a boot/load is unresolved, (4) rejected load then retry.
// The rule under test is set at each origin owner (transition guard, sim boot
// epoch, startup journal, leave guard): a superseded attempt settles silently
// — it cannot clear the new claim, persist a false failure, or leave input
// locked — while a genuine current failure stays observable. Expectations are
// hand-derived from those race definitions, not from observed output.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { installGameStartRecovery } from '../src/core/gameStartRecovery.js';
import { createGameState } from '../src/core/gameState.js';
import { createLeaveGuard } from '../src/core/leaveGuard.js';
import { runBootstrapScene, runNewGameSimBoot } from '../src/core/newGameBoot.js';
import { createRunState, validateRunState } from '../src/core/runState.js';
import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import { installStartupJournal } from '../src/core/startupJournal.js';
import { save } from '../src/save/saveSystem.js';
import { campaignFlight } from './helpers/campaignStore.mjs';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function journalFixture() {
  const listeners = new Map();
  const removes = { bus: 0, document: 0, host: 0 };
  const bus = {
    on(type, fn) {
      const rows = listeners.get(type) || [];
      rows.push(fn);
      listeners.set(type, rows);
      return () => { removes.bus += 1; rows.splice(rows.indexOf(fn), 1); };
    },
    emit(type, data) { for (const fn of listeners.get(type) || []) fn(data); },
  };
  const target = (bucket) => {
    const rows = new Map();
    return {
      addEventListener(type, fn) {
        if (!rows.has(type)) rows.set(type, new Set());
        rows.get(type).add(fn);
      },
      removeEventListener(type, fn) { removes[bucket] += 1; rows.get(type)?.delete(fn); },
      fire(type, payload = {}) { for (const fn of rows.get(type) || []) fn(payload); },
    };
  };
  const document = { ...target('document'), visibilityState: 'visible' };
  let interval = null;
  const host = {
    ...target('host'),
    document,
    location: { search: '' },
    performance: { timeOrigin: 1000 },
    setInterval(fn) { interval = fn; return 1; },
    clearInterval() { interval = null; },
  };
  const state = { mode: 'menu', tick: 0, render: { admissionRunGeneration: 1 } };
  const storage = new Map();
  let time = 0;
  const journal = installStartupJournal({
    bus, state, host, document,
    storage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) },
    now: () => ++time,
  });
  return {
    bus, state, journal, removes,
    hasInterval: () => interval != null,
    sample: () => interval?.(),
    status: () => journal.snapshot().current.status,
    documentEvent: (type, payload = {}) => document.fire(type, payload),
    lockAndUnlock() {
      for (const visibility of ['hidden', 'visible']) {
        document.visibilityState = visibility;
        document.fire('visibilitychange');
      }
    },
  };
}

function bootFixture({ physics, isCurrent, opts = {}, onStage, yieldForPresentation }) {
  const state = createGameState(47);
  state.mode = 'loading';
  const bus = createBus();
  const entered = deferred();
  const systems = new Map([
    ['world', { enterSector() {} }],
    ['physics', {
      async prepareBackend() {
        entered.resolve();
        return physics.promise;
      },
    }],
  ]);
  const helpers = {
    spawnEntity(spec) {
      const entity = { id: state.nextEntityId++, ...spec };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const boot = runNewGameSimBoot({
    state, bus, helpers, registry: systems,
    opts: { seed: 47, physicsVenueSession: true, ...opts },
    awaitPhysicsPrep: true, isCurrent, onStage, yieldForPresentation,
  });
  return { boot, state, entered };
}

test('independent simulation states may finish booting in either order', async () => {
  const physicsA = deferred(), physicsB = deferred();
  const a = bootFixture({ physics: physicsA, opts: { name: 'ONE' } });
  await a.entered.promise;
  const b = bootFixture({ physics: physicsB, opts: { name: 'TWO' } });
  await b.entered.promise;
  physicsB.resolve(true);
  assert.deepEqual(await b.boot, { ok: true });
  physicsA.resolve(true);
  assert.deepEqual(await a.boot, { ok: true });
  assert.equal(a.state.player.name, 'ONE');
  assert.equal(b.state.player.name, 'TWO');
});

test('a stale request cannot touch the roster or supersede the boot awaiting physics', async () => {
  const physics = deferred();
  const { state, entered, boot } = bootFixture({ physics, opts: { name: 'LIVE' } });
  await entered.promise;
  const bus = createBus();
  const destroyed = [];
  bus.on('entity:destroyed', p => destroyed.push(p.id));
  const stale = await runNewGameSimBoot({ state, bus, isCurrent: () => false });
  assert.deepEqual(stale, { aborted: true });
  assert.deepEqual(destroyed, []);
  physics.resolve(true);
  assert.deepEqual(await boot, { ok: true });
  assert.equal(state.player.name, 'LIVE');
});

test('cancelling the sector paint aborts the boot before scene readiness', async () => {
  const stages = [];
  const { boot } = bootFixture({
    physics: { promise: Promise.resolve(true) },
    isCurrent: () => true,
    onStage: stage => stages.push(stage),
    yieldForPresentation: () => stages.at(-1) === 'sector-built' ? null : undefined,
  });
  assert.deepEqual(await boot, { aborted: true });
  assert.equal(stages.at(-1), 'sector-built');
});

function leaveFixture() {
  const listeners = new Map();
  let intervalFn = null;
  const win = {
    location: { href: 'https://example.test/game' },
    history: { replaceState() {}, pushState() {}, back() {} },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    setInterval(fn) { intervalFn = fn; return 1; },
    clearInterval() { intervalFn = null; },
  };
  const tokenlessSwarm = (seed) => {
    const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed });
    run.phase = 'active';
    delete run.retireToken;
    return run;
  };
  const state = { simTime: 50, tick: 1, run: tokenlessSwarm(7) };
  const guard = createLeaveGuard({ win, getState: () => state });
  return {
    win, state, guard, tokenlessSwarm,
    tick: () => intervalFn?.(),
    listenerCount: (type) => listeners.get(type)?.size || 0,
    hasInterval: () => intervalFn != null,
  };
}

test('race 1: a second claim supersedes the first; the stale release and late boot cannot clear it', async () => {
  const guard = createRunTransitionGuard();
  let cancel1 = 0;
  let cancel2 = 0;
  const first = guard.claimNewGame({ seed: 1 });
  guard.bindWorkerWait(first, () => { cancel1 += 1; });
  assert.equal(guard.claimNewGame({ seed: 1 }), null, 'an identical press while pending is a duplicate, not a new claim');
  const second = guard.claimNewGame({ seed: 2 });
  assert.equal(cancel1, 1, 'superseding releases the first wait exactly once');
  guard.bindWorkerWait(second, () => { cancel2 += 1; });

  // The first boot is parked in its physics gate on its state. The second
  // claim boots the SAME state to completion (the worker lane passes
  // isCurrent=!closed, so the boot epoch is what stales the first boot).
  const latePhysics = deferred();
  const firstBoot = bootFixture({ physics: latePhysics, isCurrent: () => true, opts: { name: 'FIRST' } });
  await firstBoot.entered.promise;
  const state = firstBoot.state;
  const sameStateHelpers = {
    spawnEntity(spec) {
      const entity = { id: state.nextEntityId++, ...spec };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const readySystems = new Map([
    ['world', { enterSector() {} }],
    ['physics', { async prepareBackend() { return true; } }],
  ]);
  const secondResult = await runNewGameSimBoot({
    state, bus: createBus(), helpers: sameStateHelpers, registry: readySystems,
    opts: { seed: 48, physicsVenueSession: true, name: 'SECOND' },
    awaitPhysicsPrep: true,
    isCurrent: () => guard.isCurrent(second),
  });
  assert.deepEqual(secondResult, { ok: true });
  assert.equal(state.player.name, 'SECOND');
  const runAfterSecond = state.run;

  latePhysics.resolve(true);
  assert.deepEqual(await firstBoot.boot, { aborted: true }, 'the superseded boot settles aborted, never ok, on the new claim');
  assert.equal(state.player.name, 'SECOND', 'the stale boot cannot overwrite the new run’s name');
  assert.equal(state.run, runAfterSecond, 'the stale boot cannot replace the new run envelope');

  guard.releaseLaunch(first);
  assert.equal(cancel2, 0, 'a stale release cannot cancel the new claim’s wait');
  assert.equal(guard.isCurrent(second), true, 'the new claim is intact after the old attempt settled');
  assert.equal(validateRunState(runAfterSecond).ok, true, 'the new run envelope still validates');

  let commits = 0;
  assert.equal(guard.commit(second, () => { commits += 1; }), true, 'input/hand-off is open for the new claim');
  assert.equal(guard.commit(second, () => { commits += 1; }), false, 'commit stays one-shot');
  assert.equal(commits, 1);
  guard.releaseLaunch(second);
  guard.releaseLaunch(second);
  assert.equal(cancel2, 1, 'the second wait is released exactly once, however often release is called');
});

test('race 2: a cancelled boot resolving (or rejecting) late settles aborted and writes nothing', async () => {
  const guard = createRunTransitionGuard();
  const token = guard.claimNewGame({ seed: 1 });
  const physics = deferred();
  const fixture = bootFixture({
    physics,
    isCurrent: () => guard.isCurrent(token),
    opts: { name: 'STALE_NAME' },
  });
  await fixture.entered.promise;
  // Leave/cancel while the boot is parked: a newer generation owns the state.
  guard.begin('exit-to-menu');
  fixture.state.player.name = 'NEW_CLAIM';
  physics.resolve(false);
  assert.deepEqual(
    await fixture.boot,
    { aborted: true },
    'a late false verdict settles aborted — it must not reject as a fresh physics failure',
  );
  assert.equal(fixture.state.player.name, 'NEW_CLAIM', 'no stale name write after cancellation');
  assert.equal(guard.isCurrent(token), false);

  // Same interleaving with a late rejection instead of a false verdict.
  const guard2 = createRunTransitionGuard();
  const token2 = guard2.claimNewGame({ seed: 1 });
  const physics2 = deferred();
  const fixture2 = bootFixture({
    physics: physics2,
    isCurrent: () => guard2.isCurrent(token2),
    opts: { name: 'STALE_NAME' },
  });
  await fixture2.entered.promise;
  guard2.begin('exit-to-menu');
  fixture2.state.player.name = 'NEW_CLAIM';
  physics2.reject(new Error('late physics boom'));
  assert.deepEqual(await fixture2.boot, { aborted: true }, 'a late rejection is swallowed only because it is stale');
  assert.equal(fixture2.state.player.name, 'NEW_CLAIM');
});

test('race 2b: a cancelled scene yield spawns no opening scene into the new world', async () => {
  const state = createGameState(7);
  const bus = createBus();
  let yielded = false;
  let spawnsAfterYield = 0;
  const helpers = {
    spawnEntity(spec) {
      const entity = { id: state.nextEntityId++, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, ...spec };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      if (yielded) spawnsAfterYield += 1;
      return entity;
    },
  };
  const registry = { get: (name) => (name === 'world' ? { enterSector() {} } : null) };
  await runBootstrapScene(state, helpers, bus, registry, {
    yield: async () => { yielded = true; return null; },
  });
  assert.equal(spawnsAfterYield, 0, 'the paint lane’s cancelled verdict stops the scene half of the boot');
  assert.equal(state.entityList.length, 1, 'only the pre-yield player spawn happened');

  // Same verdict reached through ownership instead of a null yield.
  const state2 = createGameState(7);
  let yielded2 = false;
  let spawnsAfterYield2 = 0;
  const helpers2 = {
    spawnEntity(spec) {
      const entity = { id: state2.nextEntityId++, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, ...spec };
      state2.entities.set(entity.id, entity);
      state2.entityList.push(entity);
      if (yielded2) spawnsAfterYield2 += 1;
      return entity;
    },
  };
  await runBootstrapScene(state2, helpers2, bus, registry, {
    yield: async () => { yielded2 = true; return undefined; },
    isCurrent: () => !yielded2,
  });
  assert.equal(spawnsAfterYield2, 0, 'a boot superseded during the yield spawns no opening scene');
});

test('race 3: leave during an unresolved launch — late failures journal no verdict and sampling survives for the next claim', () => {
  const f = journalFixture();
  f.bus.emit('game:new', {});
  f.state.mode = 'loading';
  f.bus.emit('game:loadingProgress', { id: 'physics-authority' });
  assert.equal(f.status(), 'loading');

  // The pilot leaves while the first launch is still unresolved.
  f.bus.emit('game:exitToMenu', {});
  assert.equal(f.status(), 'exit-requested');

  // The abandoned launch settles late, even stamped with its own generation:
  // the leave already decided this launch's journal verdict.
  f.bus.emit('game:startFailed', { transitionGeneration: 1, code: 'LATE', stage: 'physics-authority', error: 'late boom' });
  assert.equal(f.status(), 'exit-requested', 'a post-leave failure must not persist as the launch verdict');

  // A new claim starts cleanly instead of inheriting the stale failure.
  f.state.render.admissionRunGeneration = 2;
  f.bus.emit('game:new', {});
  f.state.mode = 'loading';
  f.bus.emit('game:loadingProgress', { id: 'physics-authority' });
  assert.equal(f.status(), 'loading');
  assert.equal(f.hasInterval(), true, 'the new launch is sampling');

  // The first launch's failure arriving now (older generation) is stale.
  f.bus.emit('game:startFailed', { transitionGeneration: 1, code: 'LATE', stage: 'physics-authority', error: 'late boom' });
  assert.equal(f.status(), 'loading', 'a superseded generation cannot fail the current launch');
  assert.equal(f.hasInterval(), true, 'a stale failure does not stop the current launch’s sampler (input stays live)');

  // The current launch completes: the first picture is still certifiable.
  f.state.render.loadSession = { paint: { firstPlayableFrameAt: 456 }, veil: { holdsSim: false } };
  f.state.mode = 'flight';
  f.sample();
  assert.equal(f.status(), 'playing');
  assert.equal(
    f.journal.snapshot().current.events.filter((e) => e.event === 'first-playable-picture').length,
    1,
  );

  // Disposal releases every listener exactly once, however often it is called.
  f.journal.dispose();
  f.journal.dispose();
  assert.equal(f.removes.bus, 8, 'one remover per bus subscription');
  assert.equal(f.removes.document, 5, 'one remover per document listener');
  assert.equal(f.removes.host, 4, 'one remover per host listener');
});

test('race 3b: leave guard restamps a tokenless successor run instead of inheriting the dead run’s grace', () => {
  const h = leaveFixture();
  assert.equal(h.listenerCount('beforeunload'), 1);
  assert.equal(h.listenerCount('popstate'), 1);
  h.tick(); // first run (tokenless, seed 7) observed at simTime 50

  // A new boot resets the clock and begins a successor run with the same
  // seed and no retire token — the guard's seed key repeats.
  h.state.run = h.tokenlessSwarm(7);
  h.state.simTime = 0;
  h.tick();
  h.state.simTime = 5;
  assert.equal(h.guard.willPromptOnUnload(), false, 'the successor run gets its own first-10-seconds grace');
  h.state.simTime = 55;
  assert.equal(h.guard.willPromptOnUnload(), true, '55s into the successor run, closing asks — the stamp is its own');

  // A throwing cancel during supersession must not abort the new claim, and
  // the old wait is still released exactly once.
  const guard = createRunTransitionGuard();
  let cancels = 0;
  const old = guard.claimNewGame({ seed: 9 });
  guard.bindWorkerWait(old, () => { cancels += 1; throw new Error('cancel boom'); });
  const fresh = guard.begin('exit-to-menu');
  assert.equal(cancels, 1);
  assert.equal(guard.isCurrent(fresh), true, 'the leave claim survives a throwing cancel of the old wait');

  h.guard.dispose();
  h.guard.dispose();
  assert.equal(h.listenerCount('beforeunload'), 0);
  assert.equal(h.listenerCount('popstate'), 0);
  assert.equal(h.hasInterval(), false);
  assert.equal(h.guard.willPromptOnUnload(), false, 'after disposal the page can leave: input is unlocked');
});

test('race 4: a genuine rejection journals failed, and the retry succeeds cleanly', async () => {
  const f = journalFixture();
  f.bus.emit('game:new', {});
  f.state.mode = 'loading';
  f.bus.emit('game:loadingProgress', { id: 'physics-authority' });
  assert.equal(f.status(), 'loading');

  // The current launch genuinely fails: the journal verdict is failed and
  // its sampler stops (the failure stays observable, never swallowed).
  f.bus.emit('game:startFailed', { transitionGeneration: 1, code: 'PHYSICS_BACKEND_UNAVAILABLE', stage: 'physics-authority', error: 'backend down' });
  assert.equal(f.status(), 'failed');
  assert.equal(f.hasInterval(), false, 'a genuine failure stops sampling');
  assert.equal(
    f.journal.snapshot().current.events.at(-1).code,
    'PHYSICS_BACKEND_UNAVAILABLE',
    'the genuine failure row is retained',
  );

  // Retry mints a new generation; the journal leaves the failed verdict.
  f.bus.emit('game:retryStart', {});
  assert.equal(f.status(), 'launch-requested');
  f.state.render.admissionRunGeneration = 2;
  f.state.mode = 'loading';
  f.bus.emit('game:loadingProgress', { id: 'physics-authority' });
  assert.equal(f.status(), 'loading');

  // The first attempt's duplicate failure settle arrives during the retry.
  f.bus.emit('game:startFailed', { transitionGeneration: 1, code: 'PHYSICS_BACKEND_UNAVAILABLE', stage: 'physics-authority', error: 'backend down' });
  assert.equal(f.status(), 'loading', 'the retry is not failed by the first attempt’s late duplicate');

  f.state.render.loadSession = { paint: { firstPlayableFrameAt: 789 }, veil: { holdsSim: false } };
  f.state.mode = 'flight';
  f.sample();
  assert.equal(f.status(), 'playing', 'the retry completes cleanly to a playable picture');
  f.journal.dispose();

  // The guard half of the same race: a released (failed) launch can never
  // commit, and the retry claim for the same setup is a fresh token.
  const guard = createRunTransitionGuard();
  let cancels = 0;
  const failed = guard.claimNewGame({ seed: 3 });
  guard.bindWorkerWait(failed, () => { cancels += 1; });
  guard.releaseLaunch(failed);
  assert.equal(cancels, 1);
  let commits = 0;
  assert.equal(guard.commit(failed, () => { commits += 1; }), false, 'a released launch cannot commit flight after failing');
  assert.equal(commits, 0);
  const retry = guard.claimNewGame({ seed: 3 });
  assert.ok(retry && retry !== failed, 'retrying the same setup after release mints a new claim');
  assert.equal(guard.commit(retry, () => { commits += 1; }), true);
  assert.equal(commits, 1);

  // The boot half: a current physics refusal rejects observably, then the
  // same boot retried against a healthy backend succeeds.
  const refused = deferred();
  const first = bootFixture({ physics: refused, isCurrent: () => true, opts: { name: 'RETRY_ME' } });
  await first.entered.promise;
  refused.resolve(false);
  await assert.rejects(first.boot, { code: 'PHYSICS_BACKEND_UNAVAILABLE', stage: 'physics-authority' });

  const healthy = deferred();
  healthy.resolve(true);
  const retryBoot = bootFixture({ physics: healthy, isCurrent: () => true, opts: { name: 'RETRY_ME' } });
  assert.deepEqual(await retryBoot.boot, { ok: true });
  assert.equal(retryBoot.state.player.name, 'RETRY_ME');
});

// Resume is not supersede: an interruption (phone lock/unlock) and a
// same-claim failure after flight entry must still arm the prepared-run
// resume, while a superseded try's late reject stays silent. The mobile
// shape carries no generation authority; the guarded shape stamps its own
// failures with its claim generation — only the unstamped post-entry
// failure under a live authority is the ghost class.
test('resume: lock/unlock then a same-claim post-entry failure resumes the prepared run; an unstamped ghost does not', () => {
  // Mobile shape: journal + recovery, no generation authority.
  const f = journalFixture();
  let resumes = 0;
  let launches = 0;
  f.bus.on('game:new', () => { launches += 1; });
  const stopRecovery = installGameStartRecovery(f.bus, {
    retryPreparedRun() { resumes += 1; return true; },
  });
  const pictures = () => f.journal.snapshot().current.events
    .filter((e) => e.event === 'first-playable-picture').length;
  const reveal = (at) => {
    f.state.mode = 'flight';
    f.state.render.loadSession = { paint: { firstPlayableFrameAt: at }, veil: { holdsSim: false } };
    f.bus.emit('ui:loadingHidden', { mode: 'flight' });
  };

  f.bus.emit('game:new', { seed: 1 });
  f.state.mode = 'loading';
  reveal(120);
  f.lockAndUnlock();
  assert.equal(f.status(), 'playing', 'lock/unlock cannot unplay the first picture');
  assert.equal(pictures(), 1);

  // The restored frame never presented: this claim's own failure, after entry.
  f.bus.emit('game:startFailed', { code: 'RESTORED_FRAME_UNAVAILABLE' });
  f.lockAndUnlock();
  assert.equal(f.status(), 'failed', 'the interruption cannot overwrite the failed launch');
  assert.equal(pictures(), 1);

  f.bus.emit('game:retryStart', { source: 'startup-failure-overlay' });
  assert.equal(resumes, 1, 'the prepared run resumes without a second game:new');
  assert.equal(launches, 1, 'resume replays no launch press');
  assert.equal(f.status(), 'launch-requested');
  stopRecovery();
  f.journal.dispose();

  // Guarded shape: generation authority present. A stamped same-claim
  // post-entry failure resumes; an unstamped ghost after entry does not.
  const bus = createBus();
  let generation = 0;
  let guardedResumes = 0;
  const dispose = installGameStartRecovery(bus, {
    currentGeneration: () => generation,
    retryPreparedRun() { guardedResumes += 1; return true; },
  });
  bus.on('game:new', () => { generation += 1; });
  bus.emit('game:new', { seed: 42 });
  assert.equal(generation, 1);
  bus.emit('game:startFailed', { error: 'texture upload failed', transitionGeneration: 1 });
  bus.emit('game:retryStart');
  assert.equal(guardedResumes, 1, 'a pre-entry failure arms the prepared resume');

  bus.emit('ui:loadingHidden', { mode: 'flight' });
  bus.emit('game:startFailed', { error: 'ghost load' });
  bus.emit('game:retryStart');
  assert.equal(guardedResumes, 1, 'an unstamped post-entry ghost cannot replay the flight that entered');

  bus.emit('game:startFailed', {
    code: 'RESTORED_FRAME_UNAVAILABLE', error: 'no frame', transitionGeneration: 1,
  });
  bus.emit('game:retryStart');
  assert.equal(guardedResumes, 2, 'a same-claim stamped post-entry failure resumes the prepared run');
  assert.equal(generation, 1, 'resume mints no newer claim');
  dispose();
});

// The save-tail race: a Continue restore (A) is chunked across yields when the
// pilot presses F9 (B). B's press is journaled at once, but B's own restore
// cannot pass saveSystem's deferral until A's session closes — and B is still
// parked in its slot scan at that moment, so nothing is queued yet. A's
// failure tail must recognize the landed press and stay silent: its
// mode:changed-to-menu and load_failed receipts belong to a superseded try,
// and publishing them would journal a returned-to-menu/failed verdict over
// B's live launch (the presenter turns the unstamped load_failed into an
// unstamped game:startFailed the journal cannot tell from B's own). The
// fixture drives the real saveSystem session open/close and failure tail;
// only the destructive chunk walk is stubbed (the documented _restore seam
// _restorePreparedEnvelopeAsync prefers), staging the chunk-level 'loading'
// flip exactly where _restoreChunks makes it.
function saveTailFixture() {
  const bus = createBus();
  const state = createGameState(47);
  state.mode = 'menu';
  if (!state.render || typeof state.render !== 'object') state.render = {};
  state.render.admissionRunGeneration = 1;
  // The journal's host/document shim, same shape as journalFixture's.
  const listeners = new Map();
  const target = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
  };
  const document = { ...target, visibilityState: 'visible' };
  let interval = null;
  const host = {
    ...target, document, location: { search: '' }, performance: { timeOrigin: 1000 },
    setInterval(fn) { interval = fn; return 1; },
    clearInterval() { interval = null; },
  };
  const journalStorage = new Map();
  let jtime = 0;
  const journal = installStartupJournal({
    bus, state, host, document,
    storage: { getItem: k => journalStorage.get(k), setItem: (k, v) => journalStorage.set(k, v) },
    now: () => ++jtime,
  });
  // save.init reads profile settings; give it the same in-memory storage the
  // save companions install, and restore the singleton fields afterwards.
  const lsMap = new Map();
  const hadLs = Object.hasOwn(globalThis, 'localStorage');
  const prevLs = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: k => lsMap.get(k) ?? null,
    setItem: (k, v) => lsMap.set(k, String(v)),
    removeItem: k => lsMap.delete(k),
  };
  const prev = {
    state: save.state, bus: save.bus, helpers: save.helpers, registry: save.registry,
    restore: save._restore, restoreAsync: save._restoreAsync, listSlots: save.listSlots,
    readCampaign: save._readCampaign, prepareAsync: save._prepareEnvelopeStringAsync,
    beginRestoreSequence: save._beginRestoreSequence,
  };
  save.init({ state, bus, helpers: {}, registry: { get() { return null; } } });
  save._campaignId = 'x11campaign';
  const modeEvents = [];
  const saveErrors = [];
  bus.on('mode:changed', (p) => modeEvents.push(p));
  bus.on('save:error', (p) => saveErrors.push(p));
  const bGate = deferred();
  save.listSlots = async () => { await bGate.promise; return {}; };
  save._readCampaign = async () => ({
    ok: true, data: { entities: { persistent: [] } }, recovery: null,
    env: { savedAt: '2026-01-01T00:00:00.000Z', version: 1 },
  });
  let restoreCalls = 0;
  return {
    bus, state, journal, modeEvents, saveErrors, bGate,
    restoreCalls: () => restoreCalls,
    hasInterval: () => interval != null,
    sample: () => interval?.(),
    status: () => journal.snapshot().current.status,
    armJournal() {
      bus.emit('game:new', {});
      state.mode = 'loading';
      bus.emit('game:loadingProgress', { id: 'physics-authority' });
    },
    stubRestore(onFirst) {
      save._restore = (data, slot, options) => {
        restoreCalls += 1;
        const session = save._openRestoreSession(data, slot, options);
        if (restoreCalls === 1 && onFirst) onFirst();
        return save._closeRestoreSession(session, restoreCalls === 1 ? new Error('A restore boom') : null);
      };
    },
    stageLoadingFlip() {
      state.mode = 'loading';
      save._restoreModeBeforeLoading = 'menu';
    },
    driveA() {
      return save._restorePreparedEnvelopeAsync(
        { ok: true, data: { entities: { persistent: [] } } }, 'quick', {},
      );
    },
    drive(options = {}) {
      return save._restorePreparedEnvelopeAsync(
        { ok: true, data: { entities: { persistent: [] } } }, 'quick', options,
      );
    },
    restore() {
      save.state = prev.state; save.bus = prev.bus;
      save.helpers = prev.helpers; save.registry = prev.registry;
      save._restore = prev.restore; save._restoreAsync = prev.restoreAsync;
      save.listSlots = prev.listSlots;
      save._readCampaign = prev.readCampaign;
      save._prepareEnvelopeStringAsync = prev.prepareAsync;
      save._beginRestoreSequence = prev.beginRestoreSequence;
      // Session/fence fields this fixture's drives bump on the singleton are
      // not part of the assign-back set above, and campaignFlight children
      // (Object.create(save)) read any field their own init did not shadow
      // straight off this prototype. Reset them to init values so no race's
      // predicted record, press stamp, or queued transition leaks forward.
      save._restoreSequence = 0;
      save._loadPressSeq = 0;
      save._restoreSessionPressSeq = null;
      save._lastSupersededRollback = null;
      save._restoring = false;
      save._rollbackInProgress = false;
      save._pendingRunTransition = null;
      save._pendingRunTransitionSuperseded = null;
      save._restoreModeBeforeLoading = null;
      if (hadLs) globalThis.localStorage = prevLs; else delete globalThis.localStorage;
      journal.dispose();
    },
  };
}

test('race 5: a restore failing after a successor press journals no verdict for the stale try; the successor certifies normally', async () => {
  const f = saveTailFixture();
  try {
    f.stubRestore(() => {
      f.stageLoadingFlip();
      // The F9 press lands mid-restore: journaled as launch-requested at once,
      // while B's restore itself parks in the slot scan, not yet deferred.
      f.bus.emit('game:load', { slot: 'quick' });
    });
    f.armJournal();
    assert.equal(f.status(), 'loading');

    const settled = await f.driveA();
    assert.equal(settled, false, 'A’s caller still settles failed — only its superseded verdicts are withheld');
    assert.deepEqual(
      f.modeEvents.filter((e) => e.mode === 'menu' && e.previousMode === 'loading'),
      [],
      'the stale tail must not journal a returned-to-menu verdict over B’s launch',
    );
    assert.equal(
      f.saveErrors.filter((e) => e.reason === 'load_failed').length,
      0,
      'the stale tail must not publish the unstamped load_failed the presenter would latch as B’s failure',
    );
    assert.equal(f.state.mode, 'loading', 'mode stays loading for the successor that owns the screen');
    assert.equal(f.status(), 'launch-requested', 'the journal still belongs to B’s press');
    assert.equal(f.hasInterval(), true, 'B’s sampler is still armed');

    // B’s scan completes and its restore runs to success over A’s closed session.
    f.bGate.resolve();
    for (let i = 0; i < 50 && f.restoreCalls() < 2; i += 1) {
      await new Promise((resolve) => { setImmediate(resolve); });
    }
    assert.equal(f.restoreCalls(), 2, 'the successor restore ran after A closed');
    assert.equal(save._restoring, false);
    assert.equal(f.status(), 'launch-requested', 'B is still the live launch when its picture lands');

    f.state.mode = 'flight';
    f.state.render.loadSession = { paint: { firstPlayableFrameAt: 321 }, veil: { holdsSim: false } };
    f.sample();
    assert.equal(f.status(), 'playing', 'the successor launch certifies its first picture normally');
    assert.equal(
      f.journal.snapshot().current.events.filter((e) => e.event === 'first-playable-picture').length,
      1,
    );
    assert.equal(
      f.journal.snapshot().current.events.filter((e) => e.event === 'game:startFailed').length,
      0,
      'no failure verdict from the stale try is latched in the journal',
    );
  } finally {
    f.restore();
  }
});

test('race 5b: a genuine single-restore failure still returns the mode and publishes load_failed exactly as before', async () => {
  const f = saveTailFixture();
  try {
    f.stubRestore(() => { f.stageLoadingFlip(); });
    f.armJournal();
    assert.equal(f.status(), 'loading');

    assert.equal(await f.driveA(), false);
    assert.deepEqual(
      f.modeEvents.filter((e) => e.previousMode === 'loading'),
      [{ mode: 'menu', previousMode: 'loading' }],
      'with no successor press the stranded mode is handed back with its mode:changed receipt',
    );
    assert.equal(f.state.mode, 'menu');
    const failures = f.saveErrors.filter((e) => e.reason === 'load_failed');
    assert.equal(failures.length, 1, 'the genuine failure receipt is still published');
    assert.equal(failures[0].slot, 'quick');
    assert.equal(failures[0].rollback, 'not_needed');
    assert.equal(failures[0].error, 'A restore boom');
    assert.equal(f.status(), 'returned-to-menu', 'the mode verdict still reaches the journal');
    assert.equal(f.hasInterval(), false, 'sampling still stops for the settled failure');
  } finally {
    f.restore();
  }
});

// Fence pins for the restore failure tail (saveSystem :2515/:2531/:2550/:2557)
// and the pre-restore emits (:2071/:2084/:2113 and the import twin :2203).
// Mutant map pinned below: M1 _end uses the _begin-captured verdict instead of
// re-checking failure.pressSeq; M2 _deferredCaptureFailure guard deleted;
// M3 _end reads live _restoreSessionPressSeq instead of failure.pressSeq;
// M4 game:new press note (:361) deleted (race 6f), and its game:load
// bus-handler twin (:334) deleted under the defer park (race 6f2); M5
// loadAsync press note (:2087) deleted. M6 (_pendingRunTransition clause,
// :2349) is not pinned here: every
// live caller that queues a pending transition has already noted a press
// (bus handlers :333/:361, loadAsync :2071, import entry), and
// _closeRestoreSession drains the queue before any tail runs (a queued
// successor settles superseded at close, so no tail exists to fence) — the
// clause is defensive only and stays.
function rollbackSnapshotFixture() {
  return { data: { entities: { persistent: [] } }, slot: 'quick' };
}

test('race 6 (M1): a press during the rollback await fences the tail at _end — the _begin verdict is re-checked', async () => {
  const f = saveTailFixture();
  try {
    const rollbackEntered = deferred();
    const rollbackGate = deferred();
    let calls = 0;
    save._restoreAsync = async (data, slot, options) => {
      calls += 1;
      const session = save._openRestoreSession(data, slot, options);
      if (calls === 1) {
        f.stageLoadingFlip();
        return save._closeRestoreSession(session, new Error('A restore boom'));
      }
      if (calls === 2) {
        rollbackEntered.resolve();
        await rollbackGate.promise;
        return save._closeRestoreSession(session, null);
      }
      return save._closeRestoreSession(session, null);
    };
    f.armJournal();
    const settled = f.drive({ rollbackSnapshot: rollbackSnapshotFixture() });
    await rollbackEntered.promise;
    f.bus.emit('game:load', { slot: 'quick' });
    rollbackGate.resolve();
    assert.equal(await settled, false, 'A’s caller still settles failed');
    assert.equal(
      f.saveErrors.filter((e) => e.reason === 'load_failed').length, 0,
      'a press landing during the rollback await supersedes the failure: _end must re-check failure.pressSeq, not reuse the _begin verdict (which saw no press)',
    );
    assert.equal(f.state.mode, 'loading', 'the successor owns the veil');
    assert.deepEqual(f.modeEvents.filter((e) => e.previousMode === 'loading'), []);
    assert.equal(f.status(), 'launch-requested');
    f.bGate.resolve();
    for (let i = 0; i < 50 && calls < 3; i += 1) await new Promise((r) => { setImmediate(r); });
    assert.equal(calls, 3, 'the successor restore ran after the rollback closed');
    assert.equal(save._restoring, false);
  } finally {
    f.restore();
  }
});

test('race 6b: a genuine rollback-success failure still publishes load_failed at _end (sequence equality)', async () => {
  const f = saveTailFixture();
  try {
    let calls = 0;
    save._restoreAsync = async (data, slot, options) => {
      calls += 1;
      const session = save._openRestoreSession(data, slot, options);
      if (calls === 1) {
        f.stageLoadingFlip();
        return save._closeRestoreSession(session, new Error('A restore boom'));
      }
      return save._closeRestoreSession(session, null);
    };
    f.armJournal();
    assert.equal(await f.drive({ rollbackSnapshot: rollbackSnapshotFixture() }), false);
    assert.equal(calls, 2, 'the rollback restore ran');
    const failures = f.saveErrors.filter((e) => e.reason === 'load_failed');
    assert.equal(failures.length, 1, 'with no successor press the receipt still publishes');
    assert.equal(failures[0].slot, 'quick');
    assert.equal(failures[0].rollback, 'restored');
    assert.equal(failures[0].error, 'A restore boom');
  } finally {
    f.restore();
  }
});

test('race 6c (M3): a press during the outer chunks fences _end even though the rollback session overwrote the live session seq', async () => {
  const f = saveTailFixture();
  try {
    let calls = 0;
    save._restoreAsync = async (data, slot, options) => {
      calls += 1;
      const session = save._openRestoreSession(data, slot, options);
      if (calls === 1) {
        f.stageLoadingFlip();
        f.bus.emit('game:load', { slot: 'quick' });
        return save._closeRestoreSession(session, new Error('A restore boom'));
      }
      return save._closeRestoreSession(session, null);
    };
    f.armJournal();
    assert.equal(await f.drive({ rollbackSnapshot: rollbackSnapshotFixture() }), false);
    assert.equal(calls, 2, 'the rollback restore ran and overwrote _restoreSessionPressSeq with the press included');
    assert.equal(
      f.saveErrors.filter((e) => e.reason === 'load_failed').length, 0,
      '_end must compare against failure.pressSeq (the outer session snapshot), not the live session seq the rollback session overwrote',
    );
    assert.equal(f.state.mode, 'loading');
    assert.deepEqual(f.modeEvents.filter((e) => e.previousMode === 'loading'), []);
    f.bGate.resolve();
    for (let i = 0; i < 50 && calls < 3; i += 1) await new Promise((r) => { setImmediate(r); });
    assert.equal(calls, 3, 'the successor restore ran after the rollback closed');
  } finally {
    f.restore();
  }
});

test('race 6d (M2): a deferred-capture refusal after a successor press publishes no restore_prepare_failed', async () => {
  const f = saveTailFixture();
  try {
    const marker = { deferred: true };
    f.stubRestore(() => {
      f.stageLoadingFlip();
      f.bus.emit('game:load', { slot: 'quick' });
      marker.error = new Error('capture boom');
    });
    f.armJournal();
    assert.equal(await f.drive({ rollbackSnapshot: marker }), false);
    assert.equal(
      f.saveErrors.filter((e) => e.reason === 'restore_prepare_failed').length, 0,
      'the deferred-capture receipt belongs to the superseded try: the successor guard must fence it',
    );
    assert.equal(f.saveErrors.filter((e) => e.reason === 'load_failed').length, 0);
    f.bGate.resolve();
    for (let i = 0; i < 50 && f.restoreCalls() < 2; i += 1) await new Promise((r) => { setImmediate(r); });
    assert.equal(f.restoreCalls(), 2, 'the successor restore ran after A closed');
  } finally {
    f.restore();
  }
});

test('race 6e: a genuine deferred-capture refusal with no press still publishes restore_prepare_failed', async () => {
  const f = saveTailFixture();
  try {
    const marker = { deferred: true };
    f.stubRestore(() => {
      f.stageLoadingFlip();
      marker.error = new Error('capture boom');
    });
    f.armJournal();
    assert.equal(await f.drive({ rollbackSnapshot: marker }), false);
    const failures = f.saveErrors.filter((e) => e.reason === 'restore_prepare_failed');
    assert.equal(failures.length, 1, 'sequence equality still owns its receipt');
    assert.equal(failures[0].slot, 'quick');
    assert.equal(failures[0].rollback, 'unavailable');
    assert.equal(failures[0].error, 'capture boom');
  } finally {
    f.restore();
  }
});

test('race 6f (M4): a game:new successor during a Continue restore fences the stale tail', async () => {
  const f = saveTailFixture();
  try {
    f.stubRestore(() => {
      f.stageLoadingFlip();
      f.bus.emit('game:new', {});
    });
    f.armJournal();
    assert.equal(await f.driveA(), false);
    assert.equal(
      f.saveErrors.filter((e) => e.reason === 'load_failed').length, 0,
      'the game:new press note (:361) is the only signal fencing this tail — the epoch bump alone does not move the restore-tail fence',
    );
    assert.deepEqual(f.modeEvents.filter((e) => e.previousMode === 'loading'), []);
    assert.equal(f.state.mode, 'loading');
    assert.equal(f.status(), 'launch-requested');
    assert.equal(f.hasInterval(), true);
  } finally {
    f.restore();
  }
});

test('race 6f2 (M4 twin): a deferred game:load successor fences the stale tail on the bus-handler press note alone', async () => {
  const f = saveTailFixture();
  try {
    // Both production defer helpers park load() before loadAsync can run
    // (main: afterPresent/warmRuckusModel; lane service: zero timer), so
    // during the park the bus-handler press note (:334) is the only fence
    // signal for A's tail. Every other fixture presses with no defer hook,
    // so load() runs at once and loadAsync's own note (:2087) backstops a
    // deletion of :334; this park removes that backstop.
    const parkedLoads = [];
    save.helpers.deferLoadedGameRestore = (load) => {
      parkedLoads.push(load);
      return true;
    };
    let pressBefore = null;
    let pressAfter = null;
    f.stubRestore(() => {
      f.stageLoadingFlip();
      pressBefore = save._loadPressSeq;
      f.bus.emit('game:load', { slot: 'quick' }); // B press only: handler notes, defer parks load()
      pressAfter = save._loadPressSeq;
    });
    f.armJournal();
    assert.equal(await f.driveA(), false, 'A’s caller still settles failed — only its superseded verdicts are withheld');
    assert.equal(parkedLoads.length, 1, 'premise: B’s load() parked in the defer hook and never reached loadAsync during A’s tail');
    assert.equal(pressAfter, pressBefore + 1, 'premise: the only press movement during the park is the bus-handler note (:334) — no loadAsync note backstopped it');
    assert.equal(f.restoreCalls(), 1, 'B has not restored yet: its load() is still parked');
    assert.deepEqual(f.saveErrors, [], 'no save:error of any reason publishes over the parked successor’s veil');
    assert.deepEqual(
      f.modeEvents.filter((e) => e.previousMode === 'loading'),
      [],
      'the stranded pre-flip mode is not handed back over the successor: no mode:changed receipt',
    );
    assert.equal(f.state.mode, 'loading', 'mode stays loading for the successor that owns the screen');
    assert.equal(f.status(), 'launch-requested', 'the journal still belongs to B’s press');
    assert.equal(f.hasInterval(), true);

    // Release the park: the parked load() now runs loadAsync for real.
    const bSettled = parkedLoads[0]();
    f.bGate.resolve();
    assert.equal(await bSettled, true, 'the released successor load settles committed');
    assert.equal(f.restoreCalls(), 2, 'B commits exactly once after A closed — A’s restore plus B’s, no retry, no double-commit');
    assert.equal(save._restoring, false);
    assert.deepEqual(f.saveErrors, [], 'neither the fenced A nor the committed B publishes a failure receipt');
    assert.deepEqual(f.modeEvents.filter((e) => e.previousMode === 'loading'), []);
  } finally {
    delete save.helpers.deferLoadedGameRestore;
    f.restore();
  }
});

test('race 6g (M5): a direct restoreBackup successor (public path, no bus press) fences the stale tail', async () => {
  const f = saveTailFixture();
  try {
    let successor = null;
    f.stubRestore(() => {
      f.stageLoadingFlip();
      successor = save.restoreBackup('quick');
    });
    f.armJournal();
    assert.equal(await f.driveA(), false);
    assert.equal(
      f.saveErrors.filter((e) => e.reason === 'load_failed').length, 0,
      'loadAsync’s own press note (:2071) fences A here: no bus handler ran for this successor, so deleting that note lets A publish over it',
    );
    assert.deepEqual(f.modeEvents.filter((e) => e.previousMode === 'loading'), []);
    assert.equal(f.state.mode, 'loading');
    assert.equal(f.restoreCalls(), 1, 'the successor is still parked in its slot scan');
    f.bGate.resolve();
    for (let i = 0; i < 50 && f.restoreCalls() < 2; i += 1) await new Promise((r) => { setImmediate(r); });
    assert.equal(f.restoreCalls(), 2, 'the successor restore ran after A closed');
    assert.equal(await successor, true);
  } finally {
    f.restore();
  }
});

test('race 7: a successor game:load press during _readCampaign fences the stale loadAsync failure emit; the successor publishes its own', async () => {
  const f = saveTailFixture();
  try {
    f.bGate.resolve();
    const entered = deferred();
    const gate = deferred();
    save._readCampaign = () => { entered.resolve(); return gate.promise; };
    const a = save.loadAsync('quick');
    await entered.promise;
    f.bus.emit('game:load', { slot: 'quick' });
    gate.resolve({ ok: false, reason: 'checksum' });
    assert.equal(await a, true, 'the superseded load settles handled, not failed');
    for (let i = 0; i < 20; i += 1) await new Promise((r) => { setImmediate(r); });
    const failures = f.saveErrors.filter((e) => e.reason === 'checksum');
    assert.equal(
      failures.length, 1,
      'A’s read failed after B’s press but before B committed (acceptSeq/acceptEpoch unmoved): A must stay silent on the press fence, B publishes its own genuine receipt',
    );
    assert.equal(failures[0].slot, 'quick');
  } finally {
    f.restore();
  }
});

test('race 7b: a successor game:new press during _readCampaign fences the stale loadAsync failure emit', async () => {
  const f = saveTailFixture();
  try {
    f.bGate.resolve();
    const entered = deferred();
    const gate = deferred();
    save._readCampaign = () => { entered.resolve(); return gate.promise; };
    const a = save.loadAsync('quick');
    await entered.promise;
    f.bus.emit('game:new', {});
    gate.resolve({ ok: false, reason: 'checksum' });
    assert.equal(await a, true, 'the superseded load settles handled');
    assert.equal(f.saveErrors.length, 0, 'no stale receipt publishes over the new-game successor');
  } finally {
    f.restore();
  }
});

test('race 7c: a successor press during the latest-slot scan fences the stale no-save emit', async () => {
  const f = saveTailFixture();
  try {
    save._readCampaign = async () => ({ ok: false, reason: 'checksum' });
    const a = save.loadAsync('latest');
    f.bus.emit('game:load', { slot: 'quick' });
    f.bGate.resolve();
    assert.equal(await a, true, 'the superseded latest scan settles handled');
    for (let i = 0; i < 20; i += 1) await new Promise((r) => { setImmediate(r); });
    assert.equal(
      f.saveErrors.filter((e) => e.reason === 'no_save').length, 0,
      'A’s empty-scan receipt must not publish over B’s veil',
    );
    assert.equal(
      f.saveErrors.filter((e) => e.reason === 'checksum').length, 1,
      'the successor’s own genuine failure still publishes exactly once',
    );
  } finally {
    f.restore();
  }
});

test('race 7d: a successor press during the import scan fences the stale import emit', async () => {
  const f = saveTailFixture();
  try {
    const entered = deferred();
    const gate = deferred();
    save._prepareEnvelopeStringAsync = () => { entered.resolve(); return gate.promise; };
    const imp = save.loadEnvelopeFromString('{"x":1}', 'imported');
    await entered.promise;
    f.bus.emit('game:load', { slot: 'quick' });
    gate.resolve({ ok: false, reason: 'checksum' });
    assert.equal(await imp, false, 'the fenced import still reports failure to its caller');
    assert.equal(
      f.saveErrors.filter((e) => e.slot === 'imported').length, 0,
      'the superseded import must not publish over the successor’s veil',
    );
  } finally {
    f.restore();
  }
});

test('race 7e: genuine no-press failures still publish (read failure and import failure equality)', async () => {
  const f = saveTailFixture();
  try {
    f.bGate.resolve();
    save._readCampaign = async () => ({ ok: false, reason: 'load_failed' });
    assert.equal(await save.loadAsync('quick'), false);
    const failures = f.saveErrors.filter((e) => e.reason === 'load_failed');
    assert.equal(failures.length, 1, 'sequence equality owns its receipt');
    assert.equal(failures[0].slot, 'quick');
  } finally {
    f.restore();
  }
  const g = saveTailFixture();
  try {
    save._prepareEnvelopeStringAsync = async () => ({ ok: false, reason: 'checksum' });
    assert.equal(await save.loadEnvelopeFromString('{"x":1}', 'imported'), false);
    const failures = g.saveErrors.filter((e) => e.slot === 'imported');
    assert.equal(failures.length, 1, 'an unpressed import failure still publishes');
    assert.equal(failures[0].reason, 'checksum');
  } finally {
    g.restore();
  }
});

// Repair-wave pins for the shared press/rebase machinery. Mutant map:
// deleting acceptPressSeq from the loadAsync stamp (race 8/9) or the import
// stamp (race 10) makes the failure tail fence on the session singleton the
// pre-open successor press already overwrote — the stale try publishes and
// the rebase record carries the successor's own press, so the successor is
// dropped. Deleting the rebase conjunct in _restoreRequestStale drops the
// successor at its stale gate (restore calls stuck at 2). Race 9 also parks
// the successor inside prepareLocale across the rollback bump: restoring the
// raw sequence clause there drops it even though the rebase passes.
async function untilTrueX11(predicate, label) {
  // Cooperative pump, not a spin count: a successor reaches its restore stub
  // only after real fs completions (listSlots/_readCampaign) and, on lanes
  // that keep the production yield, postRestoreTask resumes (a background
  // task or zero timer — saveSystem.js postRestoreTask/_restoreFrameYield).
  // Pure setImmediate spins exhaust a count budget in wall time the fs
  // threadpool has not had, so under full-file load the budget — not a fence
  // — decided the race. Pump immediates (fs poll completions land between
  // them) and a zero timer every 16 pumps (a parked real yield resumes),
  // and bound only a genuine hang: race 13 in isolation completes its whole
  // test in ~143 ms, so 5 s is >35x the measured successor phase while a
  // wedged successor still fails.
  const deadline = Date.now() + 5000;
  let pumps = 0;
  while (!predicate()) {
    if (Date.now() >= deadline) assert.fail('timed out waiting for ' + label);
    if ((pumps++ & 15) === 15) await new Promise((r) => { setTimeout(r, 0); });
    else await new Promise((r) => { setImmediate(r); });
  }
}

function saveErrorEventsX11(events, reason) {
  return events.filter((e) => e.name === 'save:error' && (!reason || e.payload.reason === reason));
}

// Park every listSlots call after the first (the claim under test) until the
// returned gate resolves: a successor press lands (and stamps) but cannot
// reach its restore lane.
function gateListSlotsAfterX11(save, t) {
  const original = save.listSlots;
  const gate = Promise.withResolvers();
  let calls = 0;
  save.listSlots = async function (...args) {
    calls++;
    if (calls > 1) await gate.promise;
    return original.apply(save, args);
  };
  t.after(() => { delete save.listSlots; });
  return { gate, calls: () => calls };
}

// Park the claim at the rollback capture's first frame yield (#3: the
// _prepareValidatedEnvelope leg spends #1/#2 first). A successor press
// landing there is still pre-open: the claim's session has not stamped the
// session singleton yet.
function gateCaptureYieldX11(save, t) {
  const gate = Promise.withResolvers();
  const entered = Promise.withResolvers();
  let yields = 0;
  save._restoreFrameYield = async function () {
    yields++;
    if (yields === 3) { entered.resolve(); await gate.promise; }
  };
  t.after(() => { delete save._restoreFrameYield; });
  return { gate, entered };
}

// Cooperative twin of gateCaptureYieldX11 without its park: race 15 runs its
// whole test on a stubbed _restoreFrameYield, so its successor's incidental
// yields are plain microtasks. Races 13/14 keep the production yield, whose
// postRestoreTask resume (background task / zero timer) a successor must wait
// out twice in _prepareValidatedEnvelope before it can reach the restore
// stub — the timer phase full-file load starves. These races' fences are all
// evaluated before _restorePreparedEnvelopeAsync, so replacing only the
// resume mechanics changes no fence; the successor still does its real
// listSlots/_readCampaign fs work, pumped by untilTrueX11.
function stubCooperativeYieldX11(save, t) {
  save._restoreFrameYield = async function () {
    await new Promise((r) => { setImmediate(r); });
  };
  t.after(() => { delete save._restoreFrameYield; });
}

function stubPrepareLocaleX11(save, t, handler) {
  const had = Object.prototype.hasOwnProperty.call(save.helpers, 'prepareLocale');
  const prev = save.helpers.prepareLocale;
  save.helpers.prepareLocale = handler;
  t.after(() => { if (had) save.helpers.prepareLocale = prev; else delete save.helpers.prepareLocale; });
}

test('race 8 (stamp+rebase): a press before the first session open fences the tail on the claim stamp; the successor rebases and commits once', async (t) => {
  const { save, state, bus, events } = await campaignFlight(t);
  state.player.credits = 1111;
  assert.equal(await save.saveAsync('quick'), true);
  state.mode = 'paused'; // frozen boundary: eager async rollback capture
  const rig = gateCaptureYieldX11(save, t);
  let calls = 0;
  save._restoreAsync = async function (data, slot, options) {
    calls++;
    // B presses after A's capture completes (a press during the capture
    // itself now fences A handled pre-open — race 15) but before A's session
    // opens, so the open snapshots B's press into the session singleton and
    // only A's acceptPressSeq stamp can fence its failure tail.
    if (calls === 1) bus.emit('game:load', { slot: 'quick' });
    const session = save._openRestoreSession(data, slot, options);
    if (calls === 1) {
      state.mode = 'loading';
      save._restoreModeBeforeLoading = 'flight';
      return save._closeRestoreSession(session, new Error('A restore boom'));
    }
    return save._closeRestoreSession(session, null);
  };
  t.after(() => { delete save._restoreAsync; });
  const slots = gateListSlotsAfterX11(save, t);
  const a = save.loadAsync('quick');
  await rig.entered.promise;
  rig.gate.resolve(); // A capture finishes with no successor yet; B presses inside A's restore stub, before its open, and parks in scan
  assert.equal(await a, false, 'A settles failed');
  assert.equal(calls, 2, 'A failed and its rollback ran');
  assert.deepEqual(saveErrorEventsX11(events), [],
    'A’s tail fences on its acceptPressSeq stamp — the singleton snapshot at A’s open already includes B’s press, so an unstamped claim would publish here');
  slots.gate.resolve();
  await untilTrueX11(() => calls === 3, 'rebased successor restore');
  assert.deepEqual(saveErrorEventsX11(events), [], 'no failure receipt from A or B');
  assert.equal(save._lastSupersededRollback.throughSequence, 2,
    'the record holds the rollback open bump (seq 2), never corrected to B’s open bump (seq 3)');
  assert.equal(save._restoring, false);
});

test('race 9 (locale rebase): a successor parked in prepareLocale across the rollback bump still commits on the rebase', async (t) => {
  const { save, state, bus, events } = await campaignFlight(t);
  state.player.credits = 1111;
  assert.equal(await save.saveAsync('quick'), true);
  state.mode = 'paused'; // frozen boundary: eager async rollback capture
  const rig = gateCaptureYieldX11(save, t);
  const localeEntered = Promise.withResolvers();
  const localeGate = Promise.withResolvers();
  let localeCalls = 0;
  stubPrepareLocaleX11(save, t, async () => {
    localeCalls++;
    if (localeCalls === 1) { localeEntered.resolve(); await localeGate.promise; }
  });
  // A and the rollback ride the stubbed session lane; B (the successor the
  // press stamp names) delegates to the real _restoreAsync so its
  // prepareLocale leg is the production seam under test.
  const realRestoreAsync = save._restoreAsync;
  let calls = 0;
  let pB = null;
  save._restoreAsync = async function (data, slot, options) {
    calls++;
    if (options?.rollback === true) {
      const session = save._openRestoreSession(data, slot, options);
      return save._closeRestoreSession(session, null);
    }
    if (pB != null && options?.acceptPressSeq === pB) {
      return realRestoreAsync.call(save, data, slot, options);
    }
    // B presses after A's capture completes (a press during the capture
    // itself now fences A handled pre-open — race 15) but before A's session
    // opens; B's scan parks on the slots gate below, so B stamps pre-open,
    // then runs to its locale gate only after A's rollback has bumped seq.
    bus.emit('game:load', { slot: 'quick' });
    pB = save._loadPressSeq;
    const session = save._openRestoreSession(data, slot, options);
    state.mode = 'loading';
    save._restoreModeBeforeLoading = 'flight';
    return save._closeRestoreSession(session, new Error('A restore boom'));
  };
  t.after(() => { delete save._restoreAsync; });
  const slots = gateListSlotsAfterX11(save, t);
  const a = save.loadAsync('quick');
  await rig.entered.promise;
  rig.gate.resolve(); // A capture finishes; B presses inside A's stub before its open and parks in scan; A fails; rollback bumps seq to 2
  assert.equal(await a, false, 'A settles failed after its rollback');
  assert.deepEqual(saveErrorEventsX11(events), [], 'A’s fenced tail publishes nothing');
  assert.equal(events.filter((e) => e.name === 'save:loaded').length, 0, 'B is still parked in its scan');
  slots.gate.resolve(); // B's scan completes; B runs to its locale gate with seq already at the rollback bump
  await localeEntered.promise;
  assert.equal(events.filter((e) => e.name === 'save:loaded').length, 0, 'B is still parked in prepareLocale');
  localeGate.resolve();
  await untilTrueX11(() => events.some((e) => e.name === 'save:loaded'), 'rebased successor loaded');
  assert.equal(state.player.credits, 1111, 'B committed its world after the locale await spanned the rollback bump');
  assert.deepEqual(saveErrorEventsX11(events), [], 'no failure receipt from A or B');
  assert.equal(save._lastSupersededRollback.throughSequence, 2,
    'the record holds the rollback open bump (seq 2), not B’s later open bump (seq 3)');
  assert.equal(save._restoring, false);
});

test('race 10 (import stamp): a press before the import session opens fences the import tail on its stamp; the successor rebases', async (t) => {
  const { save, state, bus, events } = await campaignFlight(t);
  state.player.credits = 1111;
  assert.equal(await save.saveAsync('quick'), true);
  state.mode = 'paused'; // frozen boundary: eager async rollback capture
  const preparedImport = save._prepareEnvelope(JSON.parse(await save.exportSlotAsync('quick')));
  assert.ok(preparedImport.ok, 'premise: the import candidate prepared');
  let calls = 0;
  save._restoreAsync = async function (data, slot, options) {
    calls++;
    // B presses after the import prepare completes (a press during the
    // prepare scan itself now fences the import handled pre-open — race 13)
    // but before the import session opens, so the open snapshots B's press
    // into the session singleton and only the import stamp fences its tail.
    if (calls === 1) bus.emit('game:load', { slot: 'quick' });
    const session = save._openRestoreSession(data, slot, options);
    if (calls === 1) {
      state.mode = 'loading';
      save._restoreModeBeforeLoading = 'flight';
      return save._closeRestoreSession(session, new Error('import restore boom'));
    }
    return save._closeRestoreSession(session, null);
  };
  t.after(() => { delete save._restoreAsync; });
  const slotGate = Promise.withResolvers();
  const originalListSlots = save.listSlots;
  save.listSlots = async function (...args) {
    await slotGate.promise;
    return originalListSlots.apply(save, args);
  };
  t.after(() => { delete save.listSlots; });
  const prepGate = Promise.withResolvers();
  const prepEntered = Promise.withResolvers();
  let prepCalls = 0;
  save._prepareEnvelopeStringAsync = async function () {
    prepCalls++;
    if (prepCalls === 1) { prepEntered.resolve(); await prepGate.promise; }
    return preparedImport;
  };
  t.after(() => { delete save._prepareEnvelopeStringAsync; });
  const imp = save.loadEnvelopeFromString('{"x":1}', 'imported');
  await prepEntered.promise;
  prepGate.resolve(); // prepare finishes with no successor yet; B presses inside the import restore stub before its open and parks in scan
  assert.equal(await imp, false, 'the import settles failed');
  assert.equal(calls, 2, 'import failed and its rollback ran');
  assert.deepEqual(saveErrorEventsX11(events), [],
    'the import tail fences on its acceptPressSeq stamp — an unstamped import would publish over B here');
  slotGate.resolve();
  await untilTrueX11(() => calls === 3, 'rebased successor restore');
  assert.deepEqual(saveErrorEventsX11(events), [], 'no failure receipt from the import or B');
  assert.equal(save._restoring, false);
});

test('race 11 (scan-tail success fence): a press during _readCampaign stops the finishing op before envelopePrepared or session open', async () => {
  const f = saveTailFixture();
  try {
    const okPrepared = {
      ok: true, data: { entities: { persistent: [] } }, recovery: null,
      env: { savedAt: '2026-01-01T00:00:00.000Z', version: 1 },
    };
    let scans = 0;
    const scanGate = deferred();
    save.listSlots = async () => {
      scans++;
      if (scans > 1) await scanGate.promise; // B's scan parks; A's passes
      return {};
    };
    const readEntered = deferred();
    const readGate = deferred();
    let reads = 0;
    save._readCampaign = () => {
      reads++;
      if (reads === 1) { readEntered.resolve(); return readGate.promise; }
      return Promise.resolve(okPrepared);
    };
    let restoreCalls = 0;
    save._restore = (data, slot, options) => {
      restoreCalls++;
      const session = save._openRestoreSession(data, slot, options);
      return save._closeRestoreSession(session, null);
    };
    const preparedEvents = [];
    f.bus.on('save:envelopePrepared', (p) => preparedEvents.push(p));

    const a = save.loadAsync('quick');
    await readEntered.promise;
    f.bus.emit('game:load', { slot: 'quick' }); // B press+stamp during A's scan; B parks in its scan
    readGate.resolve(okPrepared);
    assert.equal(await a, true, 'the fenced finishing op settles handled');
    assert.equal(restoreCalls, 0, 'A never opened a session over the successor press');
    assert.equal(preparedEvents.length, 0, 'A never emitted envelopePrepared over the successor veil');
    assert.equal(save._restoring, false);

    scanGate.resolve();
    for (let i = 0; i < 50 && restoreCalls < 1; i += 1) await new Promise((r) => { setImmediate(r); });
    assert.equal(restoreCalls, 1, 'pre-open-stamped B commits exactly once — the finishing op did not consume its stamp');
    assert.equal(preparedEvents.length, 1, 'only B emitted envelopePrepared');
    assert.equal(f.saveErrors.filter((e) => e.reason === 'load_failed' || e.reason === 'no_save').length, 0);
    assert.equal(save._restoring, false);
  } finally {
    f.restore();
  }
});

test('race 12 (predicted record): a rollback open failing before its bump stamp invalidates the predicted record', async () => {
  const f = saveTailFixture();
  const realBegin = save._beginRestoreSequence;
  try {
    let failBegin = false;
    save._beginRestoreSequence = function (...args) {
      if (failBegin) throw new Error('begin boom');
      return realBegin.apply(save, args);
    };
    let calls = 0;
    save._restoreAsync = async (data, slot, options) => {
      calls++;
      if (calls === 2) failBegin = true; // the rollback open throws before _beginRestoreSequence stamps
      const session = save._openRestoreSession(data, slot, options);
      if (session && session.openFailed) {
        failBegin = false;
        throw session.error;
      }
      if (calls === 1) {
        f.stageLoadingFlip();
        return save._closeRestoreSession(session, new Error('A restore boom'));
      }
      return save._closeRestoreSession(session, null);
    };
    f.armJournal();
    assert.equal(await f.drive({ rollbackSnapshot: rollbackSnapshotFixture() }), false, 'A settles failed');
    assert.equal(save._lastSupersededRollback, null,
      'the predicted throughSequence (seq 2) must not survive an open that never bumped — a later unrelated bump to 2 would rebase a stale claim across this failure');
    const failures = f.saveErrors.filter((e) => e.reason === 'load_failed');
    assert.equal(failures.length, 1, 'the genuine rollback failure still publishes');
    assert.equal(failures[0].rollback, 'failed');
    assert.equal(failures[0].rollbackError, 'begin boom');

    // An unrelated successful session now bumps seq to the predicted value (2).
    assert.equal(await f.drive({ rollbackSnapshot: rollbackSnapshotFixture() }), true, 'the plain successor restore succeeds');
    assert.equal(save._restoreSequence, 2, 'premise: live seq reached the old prediction');
    f.bus.emit('game:new', {}); // latest press; epoch moves with it
    assert.equal(
      save._restoreRequestStale({
        acceptSeq: 1, acceptEpoch: save._runEpoch, acceptPressSeq: save._loadPressSeq,
      }),
      true,
      'a claim stamped at seq 1 stays stale — no live prediction rebases it across the unrelated bump',
    );
  } finally {
    save._beginRestoreSequence = realBegin;
    f.restore();
  }
});

test('race 13 (import success fence): a press during the import prepare scan fences the import before it opens; the successor commits', async (t) => {
  const { save, state, bus, events } = await campaignFlight(t);
  state.player.credits = 1111;
  assert.equal(await save.saveAsync('quick'), true);
  state.mode = 'paused'; // frozen boundary, as race 10
  stubCooperativeYieldX11(save, t);
  const preparedImport = save._prepareEnvelope(JSON.parse(await save.exportSlotAsync('quick')));
  assert.ok(preparedImport.ok, 'premise: the import candidate prepared');
  const restoreSlots = [];
  save._restoreAsync = async function (data, slot, options) {
    restoreSlots.push(slot);
    const session = save._openRestoreSession(data, slot, options);
    return save._closeRestoreSession(session, null);
  };
  t.after(() => { delete save._restoreAsync; });
  const slotGate = Promise.withResolvers();
  const originalListSlots = save.listSlots;
  save.listSlots = async function (...args) {
    await slotGate.promise;
    return originalListSlots.apply(save, args);
  };
  t.after(() => { delete save.listSlots; });
  const prepGate = Promise.withResolvers();
  const prepEntered = Promise.withResolvers();
  save._prepareEnvelopeStringAsync = async function () {
    prepEntered.resolve();
    await prepGate.promise;
    return preparedImport;
  };
  t.after(() => { delete save._prepareEnvelopeStringAsync; });
  const imp = save.loadEnvelopeFromString('{"x":1}', 'imported');
  await prepEntered.promise;
  bus.emit('game:load', { slot: 'quick' }); // B press+stamp during the import prepare scan; B's scan parks
  prepGate.resolve();
  assert.equal(await imp, true, 'the fenced import settles handled');
  assert.deepEqual(restoreSlots, [], 'the import never opened a session over the successor press');
  slotGate.resolve();
  await untilTrueX11(() => restoreSlots.length === 1, 'successor restore');
  assert.deepEqual(restoreSlots, ['quick'], 'the successor — not the import — commits');
  assert.deepEqual(saveErrorEventsX11(events), [], 'no failure receipt from the import or B');
  assert.equal(save._restoring, false);
});

test('race 14 (importFile press fence): a press during the FileReader read fences onload and read_failed; each successor commits', async (t) => {
  const { save, state, bus, events } = await campaignFlight(t);
  state.player.credits = 1111;
  assert.equal(await save.saveAsync('quick'), true);
  state.mode = 'paused'; // frozen boundary: eager async rollback capture
  stubCooperativeYieldX11(save, t);
  const exportRaw = await save.exportSlotAsync('quick');
  const restoreSlots = [];
  save._restoreAsync = async function (data, slot, options) {
    restoreSlots.push(slot);
    const session = save._openRestoreSession(data, slot, options);
    return save._closeRestoreSession(session, null);
  };
  t.after(() => { delete save._restoreAsync; });
  let scanGate = Promise.withResolvers();
  const originalListSlots = save.listSlots;
  save.listSlots = async function (...args) {
    await scanGate.promise;
    return originalListSlots.apply(save, args);
  };
  t.after(() => { delete save.listSlots; });
  const readers = [];
  const hadFileReader = Object.hasOwn(globalThis, 'FileReader');
  const prevFileReader = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsText(file) { this.file = file; readers.push(this); }
  };
  t.after(() => { if (hadFileReader) globalThis.FileReader = prevFileReader; else delete globalThis.FileReader; });

  // Phase 1: successor press during the read fences the onload import.
  const firstDone = Promise.withResolvers();
  save.importFile({ size: 10 }, (ok) => firstDone.resolve(ok), 'imported');
  const firstReader = readers[0];
  assert.ok(firstReader, 'premise: the read started');
  bus.emit('game:load', { slot: 'quick' }); // B press+stamp during the read; B's scan parks
  firstReader.result = exportRaw;
  firstReader.onload();
  assert.equal(await firstDone.promise, false, 'the fenced import reports not-committed');
  assert.deepEqual(restoreSlots, [], 'the import never opened over the successor press');
  scanGate.resolve();
  await untilTrueX11(() => restoreSlots.length === 1, 'first successor restore');
  assert.deepEqual(restoreSlots, ['quick'], 'the successor commits');

  // Phase 2: successor press during a second read fences its read_failed tail.
  scanGate = Promise.withResolvers();
  const secondDone = Promise.withResolvers();
  save.importFile({ size: 10 }, (ok) => secondDone.resolve(ok), 'imported');
  const secondReader = readers[1];
  assert.ok(secondReader, 'premise: the second read started');
  bus.emit('game:load', { slot: 'quick' }); // B2 press+stamp during the second read; B2's scan parks
  secondReader.onerror();
  assert.equal(await secondDone.promise, false);
  assert.deepEqual(saveErrorEventsX11(events, 'read_failed'), [], 'no read_failed published over the successor');
  assert.deepEqual(restoreSlots, ['quick'], 'the second import never opened either');
  scanGate.resolve();
  await untilTrueX11(() => restoreSlots.length === 2, 'second successor restore');
  assert.deepEqual(restoreSlots, ['quick', 'quick'], 'each successor commits exactly once');
  assert.deepEqual(saveErrorEventsX11(events), [], 'no failure receipt from either phase');
  assert.equal(save._restoring, false);
});

test('race 15 (capture press fence): a press during the rollback capture scan fences the earlier opener handled; the successor commits', async (t) => {
  const { save, state, bus, events } = await campaignFlight(t);
  state.player.credits = 1111;
  assert.equal(await save.saveAsync('quick'), true);
  state.mode = 'paused'; // frozen boundary: eager async rollback capture
  const rig = gateCaptureYieldX11(save, t);
  const restorePresses = [];
  save._restoreAsync = async function (data, slot, options) {
    restorePresses.push(options?.acceptPressSeq);
    const session = save._openRestoreSession(data, slot, options);
    return save._closeRestoreSession(session, null);
  };
  t.after(() => { delete save._restoreAsync; });
  const slots = gateListSlotsAfterX11(save, t);
  const a = save.loadAsync('quick');
  await rig.entered.promise;
  const pA = save._loadPressSeq;
  bus.emit('game:load', { slot: 'quick' }); // B press+stamp during A's capture scan; B's scan parks
  const pB = save._loadPressSeq;
  rig.gate.resolve();
  assert.equal(await a, true, 'A settles handled at the post-capture fence');
  assert.deepEqual(restorePresses, [], 'A never opened a session over the successor press');
  slots.gate.resolve();
  await untilTrueX11(() => restorePresses.length === 1, 'successor restore');
  assert.ok(pB > pA, 'premise: B pressed after A');
  assert.deepEqual(restorePresses, [pB], 'the successor — the latest press — commits exactly once');
  assert.deepEqual(saveErrorEventsX11(events), [], 'no failure receipt from A or B');
  assert.equal(save._restoring, false);
});

test('race 16 (locale press fence): a press during prepareLocale fences the earlier opener handled; the successor commits', async (t) => {
  const { save, state, bus, events } = await campaignFlight(t);
  state.player.credits = 1111;
  assert.equal(await save.saveAsync('quick'), true);
  state.player.credits = 2222; // B's commit is observable: it restores the saved 1111
  state.mode = 'paused'; // frozen boundary: eager async rollback capture
  const rig = gateCaptureYieldX11(save, t);
  const localeEntered = Promise.withResolvers();
  const localeGate = Promise.withResolvers();
  let localeCalls = 0;
  stubPrepareLocaleX11(save, t, async () => {
    localeCalls++;
    if (localeCalls === 1) { localeEntered.resolve(); await localeGate.promise; }
  });
  // Both stamped claims delegate to the real _restoreAsync: A parks in its
  // locale leg; B (pressed during A's await, parked in scan) passes its own.
  const realRestoreAsync = save._restoreAsync;
  save._restoreAsync = async function (data, slot, options) {
    if (options?.rollback === true) {
      const session = save._openRestoreSession(data, slot, options);
      return save._closeRestoreSession(session, null);
    }
    return realRestoreAsync.call(save, data, slot, options);
  };
  t.after(() => { delete save._restoreAsync; });
  const slots = gateListSlotsAfterX11(save, t);
  const a = save.loadAsync('quick');
  await rig.entered.promise;
  rig.gate.resolve(); // A capture finishes with no successor yet; A runs to its locale gate
  await localeEntered.promise;
  const seqAtLocale = save._restoreSequence;
  bus.emit('game:load', { slot: 'quick' }); // B press+stamp during A's locale await; B's scan parks
  localeGate.resolve();
  assert.equal(await a, true, 'A settles handled at the locale fence');
  assert.equal(save._restoreSequence, seqAtLocale, 'A never opened a session over the successor press');
  assert.equal(events.filter((e) => e.name === 'save:loaded').length, 0, 'no session committed yet');
  slots.gate.resolve();
  await untilTrueX11(() => events.some((e) => e.name === 'save:loaded'), 'successor loaded');
  assert.equal(state.player.credits, 1111, 'B committed its world');
  assert.deepEqual(saveErrorEventsX11(events), [], 'no failure receipt from A or B');
  assert.equal(save._restoring, false);
});

test('minor 1: a scene boot already stale at the yield seam never invokes the yield', async () => {
  const state = createGameState(7);
  const bus = createBus();
  let yieldCalls = 0;
  const helpers = {
    spawnEntity(spec) {
      const entity = { id: state.nextEntityId++, ...spec };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const registry = { get: (name) => (name === 'world' ? { enterSector() {} } : null) };
  await runBootstrapScene(state, helpers, bus, registry, {
    yield: async () => { yieldCalls += 1; return undefined; },
    isCurrent: () => false,
  });
  assert.equal(yieldCalls, 0, 'the pre-yield verdict stops the stale boot before the paint yield (and its onStage seam) fires');
  assert.equal(state.entityList.length, 1, 'only the pre-yield player spawn happened; no opening scene');
});

test('minor 2: a throwing worker-wait cancel cannot abort supersession on any release path', () => {
  const guard = createRunTransitionGuard();
  let cancels = 0;
  const throwing = () => { cancels += 1; throw new Error('cancel boom'); };
  const first = guard.claimNewGame({ seed: 11 });
  guard.bindWorkerWait(first, throwing);
  // Supersession releases the old wait (begin -> releaseLaunch) before minting.
  const second = guard.claimNewGame({ seed: 12 });
  assert.equal(cancels, 1);
  assert.equal(guard.isCurrent(second), true, 'the new claim survives a throwing cancel of the old wait');
  // Binding a cancel for a token that is no longer the launch cancels at once.
  guard.bindWorkerWait(first, throwing);
  assert.equal(cancels, 2);
  assert.equal(guard.isCurrent(second), true, 'a throwing immediate cancel cannot break the live claim');
  // Direct release of the live claim swallows the same way, exactly once.
  guard.bindWorkerWait(second, throwing);
  guard.releaseLaunch(second);
  guard.releaseLaunch(second);
  assert.equal(cancels, 3);
  const retry = guard.claimNewGame({ seed: 12 });
  assert.ok(retry && guard.isCurrent(retry), 'the next claim starts cleanly after the throwing releases');
});
