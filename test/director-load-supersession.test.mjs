// Latest-intent ownership of Continue / load / New Game, through the live press routes.
//
// Producers: the save system's own `game:load` and `game:new` bus listeners (the routes
// the title, pause menu and checkpoint retry emit), `loadAsync`, the real campaign store,
// and the real chunked restore. Failures are injected where production can throw: a
// registered system's deserialize (the missions region) inside the restore walk.
// `helpers.deferFlightAdmission` is the worker lane's real helper; it makes the restore
// walk flip the mode to 'loading' exactly as it does in the game. The New Game consumer
// below mirrors main.js's `game:new` listener (queue behind an open restore through
// `deferRunTransition`, else start now); the deferred-restore helper mirrors the
// worker's `deferLoadedGameRestore` (the press returns, the restore runs later).
//
// Invariants covered:
//  I1 only the newest press opens a session or publishes a receipt;
//  I2 an older press never beats a newer one, whichever kind (load or New Game) each is;
//  I3 a press is stamped when the player makes it, not when its deferred restore runs;
//  I4 a failed load always hands the screen back to the mode it replaced, even when a
//     newer load is queued, is still reading, or fails itself (no stuck loading screen);
//  I5 one Continue press publishes one envelope, one restore session and one save:loaded.

import assert from 'node:assert/strict';
import test from 'node:test';

import { campaignFlight } from './helpers/campaignStore.mjs';

const TRACKED = ['save:envelopePrepared', 'save:restoring', 'mode:changed'];

async function fixture(t) {
  const rig = await campaignFlight(t);
  for (const name of TRACKED) rig.bus.on(name, payload => rig.events.push({ name, payload }));
  rig.state.player.credits = 1111;
  assert.equal(await rig.save.saveAsync('quick'), true, 'premise: a campaign save exists');
  rig.events.length = 0;
  return rig;
}

const named = (events, name, reason) => events.filter(e => e.name === name
  && (!reason || e.payload?.reason === reason));

async function until(predicate, label) {
  // These waits cover real campaign-file reads, so bound them by time: a count of event-loop
  // turns runs out in milliseconds while a loaded machine is still on the disk.
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise(r => setImmediate(r));
  }
  assert.fail('timed out waiting for ' + label);
}

async function settle(n = 80) {
  for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r));
}

// Worker-style deferred restore: the press returns at once, the restore runs on release.
function holdDeferredRestores(save, t) {
  const held = [];
  save.helpers.deferLoadedGameRestore = (restore) => { held.push(restore); return true; };
  t.after(() => { delete save.helpers.deferLoadedGameRestore; });
  return {
    count: () => held.length,
    release: (i) => Promise.resolve().then(held[i]),
  };
}

// main.js's game:new consumer: queue behind an open restore, else start now.
function installNewGameConsumer(save, bus) {
  const starts = [];
  bus.on('game:new', (opts) => {
    const start = () => { starts.push(opts); };
    if (save.deferRunTransition(start)) return;
    start();
  });
  return starts;
}

// Throw from inside the restore walk (after the 'loading' flip), as a migration or a
// system's deserialize does in production. `onEnter(call)` runs first.
function failMissionsRestore(save, t, onEnter = () => {}) {
  const missions = save.registry.get('missions');
  let calls = 0;
  missions.deserializeChunked = function* failing() {
    calls++;
    onEnter(calls);
    throw new Error('missions restore boom');
  };
  t.after(() => { delete missions.deserializeChunked; });
  return () => calls;
}

// Title screen: no live pilot, so a failed load has nothing to roll back to.
function atTitle(state) {
  state.playerId = null;
  state.mode = 'menu';
}

function admitLikeTheWorker(save, t) {
  save.helpers.deferFlightAdmission = true;
  t.after(() => { delete save.helpers.deferFlightAdmission; });
}

test('legacy game:load twice, both fail inside the restore: the title comes back, one receipt', async t => {
  const { save, state, bus, events } = await fixture(t);
  atTitle(state);
  admitLikeTheWorker(save, t);
  const deferred = holdDeferredRestores(save, t);
  failMissionsRestore(save, t, (call) => {
    assert.equal(state.mode, 'loading', 'premise: the walk flipped to loading before it threw');
    if (call === 1) bus.emit('game:load', { slot: 'quick' }); // B pressed during A's restore
  });

  bus.emit('game:load', { slot: 'quick' }); // A
  assert.equal(deferred.count(), 1);
  await deferred.release(0);
  await until(() => !save._restoring && deferred.count() === 2, 'A settles with B pressed');
  await settle();
  assert.equal(state.mode, 'loading', 'the pending successor keeps the loading screen until its own result');
  assert.deepEqual(named(events, 'save:error'), [], 'superseded A publishes nothing');

  await deferred.release(1);
  await until(() => named(events, 'save:error').length === 1 && !save._restoring, 'B fails');
  await settle();
  assert.equal(state.mode, 'menu', 'never stranded on the loading screen');
  assert.equal(save._restoreModeBeforeLoading, null, 'the stranded-mode channel is spent');
  assert.equal(named(events, 'save:error').length, 1, 'only the newest press reports');
  assert.equal(named(events, 'save:error', 'load_failed')[0].payload.slot, 'quick');
  assert.deepEqual(named(events, 'save:loaded'), []);
});

test('second press fails before it opens (no save there): the title still comes back', async t => {
  const { save, state, bus, events } = await fixture(t);
  atTitle(state);
  admitLikeTheWorker(save, t);
  const deferred = holdDeferredRestores(save, t);
  failMissionsRestore(save, t, (call) => {
    if (call === 1) bus.emit('game:load', { slot: '3' }); // B: an empty manual slot
  });

  bus.emit('game:load', { slot: 'quick' });
  await deferred.release(0);
  await until(() => !save._restoring && deferred.count() === 2, 'A settles');
  await deferred.release(1);
  await until(() => named(events, 'save:error').length === 1, 'B reports');
  await settle();
  assert.equal(state.mode, 'menu');
  assert.equal(named(events, 'save:error').length, 1, 'A stays silent, B reports once');
});

test('A fails with B already queued, then B fails too: mode returns to the one A replaced', async t => {
  const { save, state, bus, events } = await fixture(t);
  atTitle(state);
  admitLikeTheWorker(save, t);
  // Park A inside its open session, after the loading flip, until B has queued.
  const missions = save.registry.get('missions');
  const parked = Promise.withResolvers();
  const resume = Promise.withResolvers();
  let parkNext = false;
  let missionCalls = 0;
  missions.deserializeChunked = function* parkThenFail() {
    missionCalls++;
    if (missionCalls === 1) {
      const until = Date.now() + 25; // one slice of real work so the walk yields here
      while (Date.now() < until) { /* spin */ }
      parkNext = true;
      yield 'parked';
    }
    throw new Error('missions restore boom');
  };
  const frameYield = save._restoreFrameYield;
  save._restoreFrameYield = async function (...args) {
    if (parkNext) { parkNext = false; parked.resolve(); await resume.promise; }
    return frameYield.apply(this, args);
  };
  t.after(() => { delete missions.deserializeChunked; delete save._restoreFrameYield; });

  const a = save.loadAsync('quick');
  await parked.promise;
  assert.equal(state.mode, 'loading', 'premise: A flipped to loading');
  bus.emit('game:load', { slot: 'quick' }); // B
  await until(() => save._pendingRunTransition != null, 'B queued behind A');
  resume.resolve();
  assert.equal(await a, true, 'A was superseded by the queued B, not failed');
  await until(() => !save._restoring && named(events, 'save:error').length === 1, 'B settles');
  await settle();
  assert.equal(state.mode, 'menu', 'B inherited A\'s pre-flip mode and handed it back');
  assert.equal(named(events, 'save:error').length, 1, 'one receipt, from B');
});

test('older New Game queued behind a restore loses to a newer Continue', async t => {
  const { save, state, bus, events } = await fixture(t);
  state.player.credits = 9999;
  const newGames = installNewGameConsumer(save, bus);
  // Park restore A inside its session so New Game has to queue.
  const missions = save.registry.get('missions');
  const proto = Object.getPrototypeOf(missions);
  const parked = Promise.withResolvers();
  const resume = Promise.withResolvers();
  let parkNext = false;
  let missionCalls = 0;
  missions.deserializeChunked = function* parkOnce(...args) {
    missionCalls++;
    if (missionCalls === 1) {
      const until = Date.now() + 25;
      while (Date.now() < until) { /* spin */ }
      parkNext = true;
      yield 'parked';
    }
    if (typeof proto.deserializeChunked === 'function') yield* proto.deserializeChunked.apply(this, args);
    else proto.deserialize?.apply(this, args);
  };
  const frameYield = save._restoreFrameYield;
  save._restoreFrameYield = async function (...args) {
    if (parkNext) { parkNext = false; parked.resolve(); await resume.promise; }
    return frameYield.apply(this, args);
  };
  t.after(() => { delete missions.deserializeChunked; delete save._restoreFrameYield; });

  const a = save.loadAsync('quick');
  await parked.promise;
  bus.emit('game:new', {});
  const queuedNewGame = save._pendingRunTransition;
  assert.ok(queuedNewGame, 'premise: New Game queued behind the open restore');
  assert.equal(newGames.length, 0);

  bus.emit('game:load', { slot: 'quick' }); // C, the newest press
  await until(() => save._pendingRunTransition && save._pendingRunTransition !== queuedNewGame,
    'Continue replaces the queued New Game');
  resume.resolve();
  await a;
  await until(() => !save._restoring && save._pendingRunTransition == null, 'queue drained');
  await settle();
  assert.equal(newGames.length, 0, 'the older New Game never starts');
  assert.equal(named(events, 'save:restoring').length, 2, 'A, then the Continue');
  assert.equal(state.player.credits, 1111, 'the Continue restored the save');
  assert.deepEqual(named(events, 'save:error'), []);
});

test('a deferred Continue overtaken by New Game before it runs stays quiet', async t => {
  const { save, state, bus, events } = await fixture(t);
  state.player.credits = 9999;
  const newGames = installNewGameConsumer(save, bus);
  const deferred = holdDeferredRestores(save, t);
  let scans = 0;
  const listSlots = save.listSlots;
  save.listSlots = function (...args) { scans++; return listSlots.apply(this, args); };
  t.after(() => { delete save.listSlots; });

  bus.emit('game:load', { slot: 'quick' }); // pressed, waiting for its paint
  bus.emit('game:new', {});                 // newer
  assert.equal(newGames.length, 1);
  await deferred.release(0);
  await settle();
  assert.equal(scans, 0, 'the stale press does not even scan the slots');
  assert.deepEqual(named(events, 'save:restoring'), [], 'no session over the New Game');
  assert.deepEqual(named(events, 'save:error'), [], 'and no receipt');
  assert.equal(state.player.credits, 9999);
});

test('a deferred Continue overtaken while a restore is running stays quiet; New Game runs', async t => {
  const { save, state, bus, events } = await fixture(t);
  const newGames = installNewGameConsumer(save, bus);
  const missions = save.registry.get('missions');
  const proto = Object.getPrototypeOf(missions);
  const parked = Promise.withResolvers();
  const resume = Promise.withResolvers();
  let parkNext = false;
  let missionCalls = 0;
  missions.deserializeChunked = function* parkOnce(...args) {
    missionCalls++;
    if (missionCalls === 1) {
      const until = Date.now() + 25;
      while (Date.now() < until) { /* spin */ }
      parkNext = true;
      yield 'parked';
    }
    if (typeof proto.deserializeChunked === 'function') yield* proto.deserializeChunked.apply(this, args);
    else proto.deserialize?.apply(this, args);
  };
  const frameYield = save._restoreFrameYield;
  save._restoreFrameYield = async function (...args) {
    if (parkNext) { parkNext = false; parked.resolve(); await resume.promise; }
    return frameYield.apply(this, args);
  };
  t.after(() => { delete missions.deserializeChunked; delete save._restoreFrameYield; });

  const r = save.loadAsync('quick');
  await parked.promise;
  const deferred = holdDeferredRestores(save, t);
  bus.emit('game:load', { slot: 'quick' }); // X, waiting for its paint
  bus.emit('game:new', {});                 // newer, queued behind R
  await deferred.release(0);                // X's paint arrives first
  await settle();
  resume.resolve();
  await r;
  await until(() => !save._restoring, 'R closes');
  await settle();
  assert.equal(newGames.length, 1, 'the New Game drains and starts');
  assert.equal(named(events, 'save:restoring').length, 1, 'X never opened a session');
  assert.deepEqual(named(events, 'save:error'), []);
});

test('the same deferred Continue with nothing newer loads normally', async t => {
  const { save, state, bus, events } = await fixture(t);
  state.player.credits = 9999;
  const deferred = holdDeferredRestores(save, t);
  bus.emit('game:load', { slot: 'quick' });
  await deferred.release(0);
  await until(() => named(events, 'save:loaded').length === 1 && !save._restoring, 'load');
  assert.equal(state.player.credits, 1111);
  assert.deepEqual(named(events, 'save:error'), []);
});

test('double Continue publishes one envelope, one session and one save:loaded', async t => {
  const { save, state, bus, events } = await fixture(t);
  state.player.credits = 9999;
  const gate = Promise.withResolvers();
  const listSlots = save.listSlots;
  let scans = 0;
  save.listSlots = async function (...args) {
    if (++scans === 1) await gate.promise; // A's scan is slow
    return listSlots.apply(this, args);
  };
  t.after(() => { delete save.listSlots; });

  bus.emit('game:load', { slot: 'quick' }); // A
  bus.emit('game:load', { slot: 'quick' }); // B
  await until(() => named(events, 'save:loaded').length === 1 && !save._restoring, 'B loads');
  gate.resolve();
  await settle();
  assert.equal(named(events, 'save:envelopePrepared').length, 1);
  assert.equal(named(events, 'save:restoring').length, 1);
  assert.equal(named(events, 'save:loaded').length, 1);
  assert.deepEqual(named(events, 'save:error'), []);
  assert.equal(state.player.credits, 1111);
});
