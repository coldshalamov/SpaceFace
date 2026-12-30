import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { applyLaneSetting } from '../src/core/simLaneCommands.js';
import { createScreenManager } from '../src/ui/screenManager.js';
import { allocateEntityId, makeEntity } from '../src/core/entity.js';
import { save as saveDefinition } from '../src/save/saveSystem.js';
import { feel as feelDefinition, screenShakeScale } from '../src/render/feel.js';
import { registerTimeBeats } from '../src/render/timeBeats.js';
import { shakeRow } from '../src/ui/screens/settings.js';
import { resolveAggregateCommand } from '../scripts/lib/ciGateGraph.mjs';
import { deferred } from './helpers/deferred.mjs';

const timeEffectsModule = await import('../src/core/timeEffects.js').catch(() => null);
const runTransitionModule = await import('../src/core/runTransitionGuard.js').catch(() => null);
const writerAuditModule = await import('../scripts/lib/timeScaleWriterAudit.mjs').catch(() => null);

assert.ok(timeEffectsModule, 'time-effects service module must exist');
assert.equal(typeof timeEffectsModule.createTimeEffects, 'function', 'time-effects service must expose createTimeEffects');
assert.ok(runTransitionModule, 'run-transition guard module must exist');
assert.equal(typeof runTransitionModule.createRunTransitionGuard, 'function',
  'run-transition guard must expose createRunTransitionGuard');
assert.ok(writerAuditModule, 'shared timeScale writer-audit module must exist');
assert.equal(typeof writerAuditModule.scanTimeScaleMutations, 'function',
  'writer audit must expose source-fixture scanning');
assert.equal(typeof writerAuditModule.auditTimeScaleWriters, 'function',
  'writer audit must expose the repository audit');
assert.equal(typeof writerAuditModule.formatTimeScaleFindings, 'function',
  'writer audit must expose stable diagnostics');

const {
  createTimeEffects, readTimeEffectsRequests, readLocalTimeEffectsSnapshot,
  applyRemoteTimeEffectsSnapshot, setTimeEffectsGeneration,
} = timeEffectsModule;
const { createRunTransitionGuard } = runTransitionModule;
const { scanTimeScaleMutations, auditTimeScaleWriters, formatTimeScaleFindings } = writerAuditModule;

assert.throws(() => createTimeEffects(null), /state/i, 'null state must be rejected');
assert.throws(() => createTimeEffects([]), /state/i, 'array state must be rejected');

const state = { timeScale: 1 };
const effects = createTimeEffects(state);
assert.equal(createTimeEffects(state), effects, 'one service instance must own each state');
assert.deepEqual(Object.keys(effects).sort(), ['clear', 'describeRequests', 'getEffectiveScale', 'holdFor', 'reset', 'set'],
  'the service exposes a wall-time hold alongside the regular time-effects requests');
assert.equal(effects.getEffectiveScale(), 1);

// Origin ownership survives pause, reset and lifecycle changes without scalar feedback.
{
  const presentation = { timeScale: 1, run: { kind: 'lab', phase: 'active' } };
  const simulation = { timeScale: 1, run: { kind: 'lab', phase: 'active' } };
  const mainEffects = createTimeEffects(presentation);
  const simEffects = createTimeEffects(simulation);
  mainEffects.set('ui:pause', { scale: 0 });
  simEffects.set('player:bullet-time', { scale: 0.35 });
  assert.equal(applyRemoteTimeEffectsSnapshot(simulation, 'presentation', readLocalTimeEffectsSnapshot(presentation)), true);
  assert.equal(applyRemoteTimeEffectsSnapshot(presentation, 'simulation', readLocalTimeEffectsSnapshot(simulation)), true);
  assert.equal(simulation.timeScale, 0);
  assert.equal(presentation.timeScale, 0);
  assert.deepEqual(Object.keys(readLocalTimeEffectsSnapshot(presentation).requests), ['ui:pause'], 'mirrors must not echo');
  const pauseRevision = readLocalTimeEffectsSnapshot(presentation).revision;
  mainEffects.set('feel:hit-stop', { scale: 0.12 });
  assert.ok(readLocalTimeEffectsSnapshot(presentation).revision > pauseRevision, 'requests change under an unchanged scale-zero hold');
  applyRemoteTimeEffectsSnapshot(simulation, 'presentation', readLocalTimeEffectsSnapshot(presentation));
  mainEffects.clear('ui:pause');
  applyRemoteTimeEffectsSnapshot(simulation, 'presentation', readLocalTimeEffectsSnapshot(presentation));
  assert.equal(simulation.timeScale, 0.12);
  mainEffects.clear('feel:hit-stop');
  applyRemoteTimeEffectsSnapshot(simulation, 'presentation', readLocalTimeEffectsSnapshot(presentation));
  assert.equal(simulation.timeScale, 0.35, 'expiry reveals the still-owned other-realm request');
  mainEffects.set('lab:speed', { labSpeed: 4 });
  simEffects.set('lab:limit', { labSpeed: 2 });
  applyRemoteTimeEffectsSnapshot(simulation, 'presentation', readLocalTimeEffectsSnapshot(presentation));
  assert.equal(simulation.timeScale, 0.7, 'compose request channels once, rather than multiplying already-derived scalars');
  mainEffects.set('runtime:loading', { scale: 0 });
  applyRemoteTimeEffectsSnapshot(simulation, 'presentation', readLocalTimeEffectsSnapshot(presentation));
  simEffects.reset();
  assert.equal(simulation.timeScale, 0, 'a sim reset cannot release presentation loading');
  assert.deepEqual(readLocalTimeEffectsSnapshot(simulation).requests, {});
  const old = readLocalTimeEffectsSnapshot(presentation);
  setTimeEffectsGeneration(simulation, 2);
  assert.equal(applyRemoteTimeEffectsSnapshot(simulation, 'presentation', old), false, 'old lifecycle request snapshots cannot revive a hold');
  setTimeEffectsGeneration(presentation, 2);
  mainEffects.clear('runtime:loading');
  applyRemoteTimeEffectsSnapshot(simulation, 'presentation', readLocalTimeEffectsSnapshot(presentation));
  assert.equal(simulation.timeScale, 4);
  assert.equal(applyRemoteTimeEffectsSnapshot(simulation, 'presentation', readLocalTimeEffectsSnapshot(presentation)), false, 'duplicate revisions are inert');
  simulation.run.phase = 'inactive';
  assert.equal(simEffects.getEffectiveScale(), 1, 'remote lab speed uses the same live-run gate');
}

const staleScalarState = { timeScale: 0 };
assert.deepEqual(readTimeEffectsRequests(staleScalarState), {});
assert.equal(staleScalarState.timeScale, 0, 'a diagnostic read must not create a service or release a freeze');
const staleScalarEffects = createTimeEffects(staleScalarState);
assert.equal(staleScalarEffects.getEffectiveScale(), 1);
assert.equal(staleScalarState.timeScale, 1,
  'first acquisition must normalize an unowned stale scalar to the empty-request effective value');

{
  const playerState = createGameState(47);
  const pause = createTimeEffects(playerState);
  pause.set('ui:pausing-screen', { scale: 0 });
  assert.equal(applyLaneSetting(playerState, 'timeScale', 0.5), true);
  assert.equal(playerState.timeScale, 0, 'a lane slow-time request preserves the active modal pause');
  pause.clear('ui:pausing-screen');
  assert.equal(playerState.timeScale, 0.5, 'clearing the modal reveals the outstanding lane request');
  pause.set('feel:hit-stop', { scale: 0.12 });
  assert.equal(applyLaneSetting(playerState, 'timeScale', 1), true);
  assert.equal(playerState.timeScale, 0.12, 'a lane resume only clears its own request');
  pause.clear('feel:hit-stop');
  assert.equal(playerState.timeScale, 1);
}

for (const source of ['', '   ', null, 4]) {
  assert.throws(() => effects.set(source, { scale: 0.5 }), /source/i, `invalid source ${String(source)} must be rejected`);
  assert.throws(() => effects.clear(source), /source/i, `invalid clear source ${String(source)} must be rejected`);
}
for (const scale of [-0.01, 1.01, NaN, Infinity, '0.5', null]) {
  assert.throws(() => effects.set('invalid-scale', { scale }), /scale/i, `invalid scale ${String(scale)} must be rejected`);
}
assert.throws(() => effects.set('invalid-request'), /scale|request/i, 'missing request must be rejected');

effects.set('flyby-focus', { scale: 0.5 });
assert.equal(state.timeScale, 0.5);
effects.set('feel:hit-stop', { scale: 0.12 });
assert.equal(state.timeScale, 0.12);
effects.set('ui:pausing-screen', { scale: 0 });
assert.equal(state.timeScale, 0);
const freezeSnapshot = readTimeEffectsRequests(state);
assert.equal(freezeSnapshot['ui:pausing-screen'].scale, 0);
freezeSnapshot['ui:pausing-screen'].scale = 1;
assert.equal(readTimeEffectsRequests(state)['ui:pausing-screen'].scale, 0,
  'diagnostic snapshots cannot mutate the real freeze owners');
effects.set('feel:hit-stop', { scale: 0.2 });
assert.equal(state.timeScale, 0, 'same-source replacement must not defeat a lower request');
effects.clear('unknown-source');
assert.equal(state.timeScale, 0, 'clearing an unknown source must be idempotent');
effects.clear('ui:pausing-screen');
assert.equal(state.timeScale, 0.2);
effects.clear('feel:hit-stop');
assert.equal(state.timeScale, 0.5);
effects.clear('flyby-focus');
assert.equal(state.timeScale, 1);

effects.set('ui:pausing-screen', { scale: 0 });
effects.set('flyby-focus', { scale: 0.5 });
effects.clear('flyby-focus');
assert.equal(state.timeScale, 0, 'clear order must preserve remaining pause');
effects.clear('ui:pausing-screen');
assert.equal(state.timeScale, 1);

effects.set('flyby-focus', { scale: 0.5 });
effects.set('feel:hit-stop', { scale: 0.12 });
effects.reset();
assert.equal(state.timeScale, 1, 'reset must clear every transient request');
assert.equal(effects.getEffectiveScale(), 1);

installDomFixture();
await testRunTransitionGuard(createRunTransitionGuard, createTimeEffects);
testScreenManagerComposition(createTimeEffects);
testFeelComposition(createTimeEffects);
await testSaveRestoreComposition(createTimeEffects);
await testSerializedRestoreTransitions(createTimeEffects, createRunTransitionGuard);
testTimeScaleWriterAudit(scanTimeScaleMutations);
testDiagnosticTimeScaleCopies(auditTimeScaleWriters);
testWriterAndRuntimeContracts(auditTimeScaleWriters, formatTimeScaleFindings);

console.log('time-effects: service, UI, feel, save, and writer contracts PASS');

async function testRunTransitionGuard(createGuard, createEffects) {
  {
    const guard = createGuard();
    assert.equal(guard.generation, 0, 'the worker and save routes start on the same generation');
    const first = guard.begin('load:A');
    const second = guard.begin('load:B');
    const forged = Object.freeze({ generation: second.generation, label: second.label });
    const spreadClone = { ...second };
    const structuredCloneToken = typeof structuredClone === 'function'
      ? structuredClone(second)
      : JSON.parse(JSON.stringify(second));
    assert.equal(guard.isCurrent(first), false, 'a newer transition must invalidate the older token');
    assert.equal(guard.isCurrent(second), true);
    for (const token of [forged, spreadClone, structuredCloneToken]) {
      assert.equal(guard.isCurrent(token), false, 'forged/cloned current-generation tokens must not be issued identities');
    }
    let actions = 0;
    for (const token of [forged, spreadClone, structuredCloneToken]) {
      assert.equal(guard.commit(token, () => { actions += 1; }), false,
        'forged/cloned tokens must never commit');
    }
    assert.equal(guard.commit(second, () => { actions += 1; }), true);
    assert.equal(guard.commit(second, () => { actions += 1; }), false, 'one issued token must commit at most once');
    assert.equal(actions, 1, 'only the exact issued current token may run one commit action');
  }

  {
    const route = createTransitionRouteFixture(createGuard, createEffects);
    const gateA = deferred();
    const gateB = deferred();
    const runA = route.startLoad('A', gateA.promise);
    const runB = route.startLoad('B', gateB.promise);
    gateA.resolve();
    await runA;
    assert.deepEqual(route.snapshot(), {
      mode: 'loading', timeScale: 0, routeId: 'B', closes: 0, flights: 0, errors: 0, toasts: 0,
    }, 'settling stale A must leave newer B loading and frozen without UI/error effects');
    gateB.resolve();
    await runB;
    assert.deepEqual(route.snapshot(), {
      mode: 'flight', timeScale: 1, routeId: 'B', closes: 1, flights: 1, errors: 0, toasts: 0,
    }, 'settling current B must enter flight and close UI exactly once');
  }

  for (const staleOutcome of ['resolve', 'reject']) {
    const route = createTransitionRouteFixture(createGuard, createEffects);
    const gateA = deferred();
    const runA = route.startLoad('A', gateA.promise);
    route.startNewGame('C');
    const before = route.snapshot();
    if (staleOutcome === 'resolve') gateA.resolve();
    else gateA.reject(new Error('stale A fixture'));
    await runA;
    assert.deepEqual(route.snapshot(), before,
      `${staleOutcome} of stale load A must not change new-game C mode, sources, UI, or errors`);
  }

  {
    const route = createTransitionRouteFixture(createGuard, createEffects);
    const gate = deferred();
    const current = route.startLoad('current-failure', gate.promise);
    gate.reject(new Error('current visual gate'));
    await assert.rejects(current, /current visual gate/);
    assert.deepEqual(route.snapshot(), {
      mode: 'menu', timeScale: 0, routeId: 'current-failure', closes: 0, flights: 0, errors: 1, toasts: 1,
    }, 'current transition failure must surface once, freeze the failure route, and rethrow');
  }
}

function createTransitionRouteFixture(createGuard, createEffects) {
  const guard = createGuard();
  const state = { mode: 'menu', timeScale: 1 };
  const effects = createEffects(state);
  const observed = { routeId: null, closes: 0, flights: 0, errors: 0, toasts: 0 };
  const freeze = { scale: 0 };

  async function startLoad(routeId, readiness) {
    const token = guard.begin(`load:${routeId}`);
    observed.routeId = routeId;
    state.mode = 'loading';
    effects.set('runtime:loading', freeze);
    try {
      await readiness;
      if (!guard.isCurrent(token)) return { stale: true };
      guard.commit(token, () => {
        state.mode = 'flight';
        effects.clear('runtime:loading');
        observed.flights += 1;
        observed.closes += 1;
      });
      return { stale: false };
    } catch (error) {
      if (!guard.isCurrent(token)) return { stale: true };
      state.mode = 'menu';
      effects.set('runtime:start-failed', freeze);
      effects.clear('runtime:loading');
      observed.errors += 1;
      observed.toasts += 1;
      throw error;
    }
  }

  function startNewGame(routeId) {
    guard.begin(`new-game:${routeId}`);
    observed.routeId = routeId;
    state.mode = 'loading';
    effects.reset();
    effects.set('runtime:loading', freeze);
  }

  function snapshot() {
    return {
      mode: state.mode,
      timeScale: state.timeScale,
      routeId: observed.routeId,
      closes: observed.closes,
      flights: observed.flights,
      errors: observed.errors,
      toasts: observed.toasts,
    };
  }

  return { startLoad, startNewGame, snapshot };
}

function testScreenManagerComposition(createEffects) {
  const state = createGameState(2);
  state.mode = 'flight';
  const bus = createBus();
  const emitted = [];
  bus.on('sim:pause', () => emitted.push('pause'));
  bus.on('sim:resume', () => emitted.push('resume'));
  const manager = createScreenManager({ state, bus });
  manager.register({ id: 'pause', onShow() { if (state.mode === 'flight') state.mode = 'paused'; } });
  manager.register({ id: 'settings' });

  const effects = createEffects(state);
  effects.set('flyby-focus', { scale: 0.5 });
  manager.syncVisibility();
  assert.equal(state.timeScale, 0.5);

  manager.pushScreen('pause');
  assert.equal(state.timeScale, 0, 'opening a pausing screen must request a UI freeze');
  assert.deepEqual(emitted, ['pause'], 'first pausing screen must emit exactly one pause');
  manager.pushScreen('settings');
  assert.equal(state.timeScale, 0);
  assert.deepEqual(emitted, ['pause'], 'nested pausing screens must not emit another pause');
  manager.popScreen();
  assert.equal(state.timeScale, 0, 'closing one nested screen must retain the UI freeze');
  manager.popScreen();
  assert.equal(state.timeScale, 0.5, 'UI resume must preserve an external Focus request');
  assert.deepEqual(emitted, ['pause', 'resume'], 'closing the last pausing screen must emit one resume');
  assert.equal(state.mode, 'flight');

  state.ui.docked = true;
  manager.syncVisibility();
  assert.equal(state.timeScale, 0, 'docked state must freeze even with an empty stack');
  assert.deepEqual(emitted, ['pause', 'resume', 'pause']);
  state.ui.docked = false;
  manager.syncVisibility();
  assert.equal(state.timeScale, 0.5);
  assert.deepEqual(emitted, ['pause', 'resume', 'pause', 'resume']);

  manager.pushScreen('pause');
  assert.equal(state.timeScale, 0);
  effects.reset();
  assert.equal(state.timeScale, 1, 'service reset intentionally drops every transient request');
  manager.syncVisibility();
  assert.equal(state.timeScale, 0, 'pause reconciliation must repair a reset request while pauseEmitted remains true');
  assert.equal(emitted.filter((event) => event === 'pause').length, 3, 'repair must not duplicate sim:pause');
  effects.reset();
  bus.emit('mode:changed', { mode: state.mode });
  assert.equal(state.timeScale, 0, 'mode changes must reconcile the pausing-screen request');
  effects.reset();
  bus.emit('save:error', { reason: 'fixture' });
  assert.equal(state.timeScale, 0, 'save errors must reconcile the pausing-screen request');
  manager.closeAll();
  assert.equal(state.timeScale, 1, 'closing UI after reset repair must release its request');
}

function testFeelComposition(createEffects) {
  {
    const { state, bus, feel } = makeFeelFixture(createEffects, 2);
    const kicks = [], holds = [], edges = [];
    const controls = {
      slider(label, read, min, max, step, format, write) {
        assert.equal(label, 'Hero moments');
        write(25, true);
      },
      shortcut(label, value) {
        assert.equal(label, 'Hero moments');
        assert.equal(value, '25%');
      },
    };
    shakeRow(controls, state.settings, true, (group, key, value) => { state.settings[group][key] = value; });
    shakeRow(controls, state.settings, false);
    state.entities.get(1).hullMax = 100;
    state.render.cameraCtrl = { kickForHeroBeat() { kicks.push(screenShakeScale(state.settings)); } };
    feel._edgePulse = fx => edges.push(fx.nx);
    const off = registerTimeBeats({ state, bus,
      timeEffects: { holdFor(_, row) { holds.push(row.holdMs); }, clear() {} } });
    bus.emit('combat:damage', { targetId: 1, hullDamage: 15, hullHit: true, amount: 15,
      normal: { x: -1, z: 0 }, before: { hull: 100 }, after: { hull: 85 } });
    assert.deepEqual(edges, [-1], 'hard hit reads on the struck edge');
    assert.deepEqual(kicks, []);
    assert.deepEqual(holds, []);
    bus.emit('hero:beat', { cause: 'throwKillHeavy', impactNormal: { x: 1, z: 0 } });
    assert.deepEqual(holds, [45]);
    assert.deepEqual(kicks, [.25]);
    off();
    feel.destroy();
  }
  // Presentation beats never write the world clock: 'feel:hit-stop' is a retired source name
  // that init/reset/destroy only ever clear. Explicit owners — Focus, pauses, restore —
  // compose exactly as before, untouched by anything a beat does.
  {
    const { state, bus, feel, effects } = makeFeelFixture(createEffects, 3);
    effects.set('flyby-focus', { scale: 0.5 });
    bus.emit('combat:damage', { brokeShield: true, isPlayer: true, amount: 10, pos: { x: 0, z: 0 } });
    feel.frame(0, state);
    assert.equal(state.timeScale, 0.5, 'a presentation beat must never dip below the Focus bound');
    assert.deepEqual(Object.keys(effects.describeRequests()), ['flyby-focus'],
      'the beat arms no request of its own');
    feel.frame(0.1, state);
    assert.equal(state.timeScale, 0.5, 'the beat window expiring cannot touch the Focus owner');

    bus.emit('combat:damage', { brokeShield: true, isPlayer: true, amount: 10, pos: { x: 0, z: 0 } });
    feel.frame(0, state);
    effects.set('ui:pausing-screen', { scale: 0 });
    bus.emit('sim:pause', {});
    assert.equal(state.timeScale, 0, 'the UI pause owner keeps its freeze through the reset');
    effects.clear('ui:pausing-screen');
    assert.equal(state.timeScale, 0.5);

    // del-feel-zombie: feel neither writes nor clears the clock service, so the retired
    // 'feel:hit-stop' name is a lease nobody parks any more. A stale one left by a hypothetical
    // foreign owner is simply not feel's business — lifecycle events keep their own owners, and
    // feel's beats never re-arm the name.
    for (const event of ['sim:pause', 'game:new', 'save:restoring', 'save:loaded']) {
      effects.set('feel:hit-stop', { scale: 0.12 });
      bus.emit(event, {});
      assert.deepEqual(effects.describeRequests()['feel:hit-stop'], { scale: 0.12 },
        `${event}: feel owns no clock lease — it neither clears nor re-arms the retired name`);
      effects.clear('feel:hit-stop');
      bus.emit('combat:damage', { brokeShield: true, isPlayer: true, amount: 10, pos: { x: 0, z: 0 } });
      feel.frame(0, state);
      assert.equal(state.timeScale, 0.5, `${event}: fresh beats still never write the clock`);
      assert.equal(effects.describeRequests()['feel:hit-stop'], undefined,
        `${event}: beats must not re-arm the retired source`);
    }
  }

  {
    const { state, bus, feel } = makeFeelFixture(createEffects, 4);
    state.settings.video.motionReduce = true;
    bus.emit('combat:damage', { brokeShield: true, isPlayer: true, amount: 10, pos: { x: 0, z: 0 } });
    feel.frame(0, state);
    assert.equal(state.timeScale, 1, 'reduced motion keeps the clock untouched');
    assert.equal(feel._fovPunch, 0, 'reduced motion keeps the vestibular punch off');
  }

  {
    const { state, bus, feel } = makeFeelFixture(createEffects, 5);
    bus.emit('player:death', {});
    feel.frame(0, state);
    assert.ok(feel._fovPunch > 0 || feel._vig > 0, 'the death punch and wash still land');
    const samples = [state.timeScale];
    for (let i = 0; i < 8; i += 1) {
      feel.frame(0.05, state);
      samples.push(state.timeScale);
    }
    assert.ok(samples.every((s) => s === 1),
      `the death beat is presentation only — the clock stays at 1 (got ${samples.join(', ')})`);
  }
}

function makeFeelFixture(createEffects, seed) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.playerId = 1;
  state.ui.screenStack = [];
  state.ui.docked = false;
  state.entities.set(1, { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 } });
  state.entityList.push(state.entities.get(1));
  const bus = createBus();
  const effects = createEffects(state);
  const feel = Object.create(feelDefinition);
  feel.init({ state, bus, helpers: {}, timeEffects: effects });
  return { state, bus, feel, effects };
}

async function testSaveRestoreComposition(createEffects) {
  {
    const fixture = makeSaveFixture(createEffects);
    fixture.effects.set('flyby-focus', { scale: 0.5 });
    const ok = fixture.save.loadEnvelope({ fmt: 'wrong', data: {} }, 'invalid');
    assert.equal(ok, false);
    assert.equal(fixture.state.timeScale, 0.5, 'validation failure must preserve every existing effect');
  }

  {
    const fixture = makeSaveFixture(createEffects);
    fixture.effects.set('flyby-focus', { scale: 0.5 });
    fixture.save.loadEnvelope(fixture.envelope, 'sync');
    assert.equal(fixture.state.timeScale, 1, 'sync restore without a visual finalizer must release its freeze');
    assert(fixture.events.some((entry) => entry.type === 'save:restoring'), 'destructive restore must announce save:restoring');
  }

  {
    const gate = deferred();
    const fixture = makeSaveFixture(createEffects, () => gate.promise);
    fixture.save.loadEnvelope(fixture.envelope, 'deferred');
    assert.equal(fixture.state.timeScale, 0, 'deferred visual finalizer must keep the restore frozen');
    gate.resolve();
    await settlePromises();
    assert.equal(fixture.state.timeScale, 1, 'settled visual finalizer must release its own restore source');
  }

  {
    const fixture = makeSaveFixture(createEffects);
    fixture.save._restoreMeta = () => { throw new Error('destructive fixture'); };
    const beforeIds = [...fixture.state.entities.keys()];
    const beforePlayer = fixture.state.entities.get(fixture.state.playerId) || null;
    const beforePose = beforePlayer ? { x: beforePlayer.pos?.x, z: beforePlayer.pos?.z, hull: beforePlayer.hull } : null;
    assert.equal(fixture.save.loadEnvelope(fixture.envelope, 'destructive-failure'), false,
      'destructive restore failure must refuse through the public route');
    assert.equal(fixture.events.filter((entry) => entry.type === 'save:error').length, 1,
      'exactly one save:error surfaces the refusal');
    assert.deepEqual([...fixture.state.entities.keys()], beforeIds,
      'entity ids are unchanged after the refused load');
    if (beforePlayer) {
      assert.deepEqual({ x: beforePlayer.pos?.x, z: beforePlayer.pos?.z, hull: beforePlayer.hull }, beforePose,
        'player position and hull are unchanged after the refused load');
    }
    assert.equal(fixture.state.timeScale, 1, 'destructive restore failure must not leave slow-time stuck');
  }

  {
    const fixture = makeSaveFixture(createEffects, () => Promise.reject(new Error('visual fixture')));
    const originalError = console.error;
    console.error = () => {};
    try {
      fixture.save.loadEnvelope(fixture.envelope, 'visual-failure');
      assert.equal(fixture.state.timeScale, 0);
      await settlePromises();
      assert.equal(fixture.state.timeScale, 1, 'async visual failure must clear the restore request');
      assert(fixture.events.some((entry) => entry.type === 'save:error' && entry.payload.reason === 'visual_gate_failed'));
    } finally {
      console.error = originalError;
    }
  }

  {
    const first = deferred();
    const second = deferred();
    let call = 0;
    const fixture = makeSaveFixture(createEffects, () => (++call === 1 ? first.promise : second.promise));
    fixture.save.loadEnvelope(fixture.envelope, 'first');
    fixture.save.loadEnvelope(fixture.envelope, 'second');
    first.resolve();
    await settlePromises();
    assert.equal(fixture.state.timeScale, 0, 'older finalizer must not clear a newer restore freeze');
    second.resolve();
    await settlePromises();
    assert.equal(fixture.state.timeScale, 1, 'newest finalizer settlement must release the newest restore freeze');
  }
}

async function testSerializedRestoreTransitions(createEffects, createGuard) {
  for (const nestedAt of ['save:restoring', 'save:loaded']) {
    const fixture = makeSerializedRestoreFixture(createEffects, createGuard);
    let nestedResult = null;
    fixture.bus.on(nestedAt, ({ slot }) => {
      if (slot === 'A') nestedResult = fixture.save.loadEnvelope(fixture.envelopeFor('B'), 'B');
    });

    const outerResult = fixture.save.loadEnvelope(fixture.envelopeFor('A'), 'A');
    assert.equal(nestedResult, true,
      `${nestedAt} nested restore must return a queued marker without starting B reentrantly`);
    assert.equal(fixture.state.fixtureRoute, 'B', `${nestedAt} drain must leave B as authoritative state`);
    assert.equal(fixture.state.mode, 'loading');
    assert.equal(fixture.state.timeScale, 0, 'drained B must own the active restore/loading freeze');
    assert.deepEqual(fixture.finalizerStarts, ['B'],
      'only the winning route can publish a pilot after physics adoption');
    assert.equal(outerResult, true);

    fixture.gateFor('B').resolve();
    await settlePromises();
    assert.deepEqual(fixture.snapshot(), {
      route: 'B', mode: 'flight', timeScale: 1, flights: 1, closes: 1,
      saveErrors: 0, gameFailures: 0, toasts: 0,
    }, 'current B settlement must enter flight and close UI exactly once');
  }

  {
    const fixture = makeSerializedRestoreFixture(createEffects, createGuard);
    let queuedNewGame = null;
    fixture.bus.on('save:restoring', ({ slot }) => {
      if (slot === 'A') queuedNewGame = fixture.requestNewGame('C');
    });

    fixture.save.loadEnvelope(fixture.envelopeFor('A'), 'A');
    assert.equal(queuedNewGame && queuedNewGame.queued, true,
      'main-style New Game request must defer its entire token/start operation during restore');
    assert.deepEqual(fixture.finalizerStarts, [], 'a queued New Game cancels visual admission for A');
    assert.equal(fixture.newGameStarts, 1);
    assert.deepEqual(fixture.snapshot(), {
      route: 'C', mode: 'loading', timeScale: 0, flights: 0, closes: 0,
      saveErrors: 0, gameFailures: 0, toasts: 0,
    });
    assert.equal(fixture.events.filter((entry) => entry.type === 'settings:changed').length, 0,
      'A must not publish stale settings effects when a newer route is queued');

  }

  // A visual promise can settle late only if the new request arrived after
  // synchronous restore finished and the gate had actually opened.
  for (const staleOutcome of ['resolve', 'reject']) {
    const fixture = makeSerializedRestoreFixture(createEffects, createGuard);
    fixture.save.loadEnvelope(fixture.envelopeFor('A'), 'A');
    assert.deepEqual(fixture.finalizerStarts, ['A']);
    fixture.requestNewGame('C');
    if (staleOutcome === 'resolve') fixture.gateFor('A').resolve();
    else fixture.gateFor('A').reject(new Error('stale A visual failure'));
    await settlePromises();
    assert.deepEqual(fixture.snapshot(), {
      route: 'C', mode: 'loading', timeScale: 0, flights: 0, closes: 0,
      saveErrors: 0, gameFailures: 0, toasts: 0,
    }, `${staleOutcome} of stale A must not change C sources, UI, errors, or toasts`);
  }

  {
    const fixture = makeSerializedRestoreFixture(createEffects, createGuard);
    const queuedMarkers = [];
    fixture.bus.on('save:restoring', ({ slot }) => {
      if (slot !== 'A') return;
      queuedMarkers.push(fixture.save.loadEnvelope(fixture.envelopeFor('B'), 'B'));
      queuedMarkers.push(fixture.requestNewGame('C'));
      queuedMarkers.push(fixture.save.loadEnvelope(fixture.envelopeFor('D'), 'D'));
    });

    fixture.save.loadEnvelope(fixture.envelopeFor('A'), 'A');
    assert(queuedMarkers.every((marker) => marker === true || (marker && marker.queued)),
      'each nested request must acknowledge deferral');
    assert.equal(fixture.state.fixtureRoute, 'D', 'latest queued route D must win');
    assert.deepEqual(fixture.events
      .filter((entry) => entry.type === 'save:restoring')
      .map((entry) => entry.payload.slot), ['A', 'D'],
    'superseded B and C routes must never start or emit lifecycle events');
    assert.deepEqual(fixture.finalizerStarts, ['D']);
    assert.equal(fixture.newGameStarts, 0, 'superseded New Game C must never mutate state');

    fixture.gateFor('D').resolve();
    await settlePromises();
    assert.deepEqual(fixture.snapshot(), {
      route: 'D', mode: 'flight', timeScale: 1, flights: 1, closes: 1,
      saveErrors: 0, gameFailures: 0, toasts: 0,
    });
  }

  {
    const fixture = makeSerializedRestoreFixture(createEffects, createGuard);
    fixture.save.loadEnvelope(fixture.envelopeFor('current-failure'), 'current-failure');
    const originalError = console.error;
    console.error = () => {};
    try {
      fixture.gateFor('current-failure').reject(new Error('current visual failure'));
      await settlePromises();
    } finally {
      console.error = originalError;
    }
    assert.deepEqual(fixture.snapshot(), {
      route: 'current-failure', mode: 'menu', timeScale: 0, flights: 0, closes: 0,
      saveErrors: 1, gameFailures: 1, toasts: 1,
    }, 'current finalizer failure must surface exactly once through each owned player/save channel');
  }

  {
    const fixture = makeSerializedRestoreFixture(createEffects, createGuard);
    assert.throws(() => fixture.save.deferRunTransition(null), /callback/i,
      'save transition deferral must reject non-callable work');
    let ran = false;
    assert.equal(fixture.save.deferRunTransition(() => { ran = true; }), false,
      'deferral outside restore must return false without executing the callback');
    assert.equal(ran, false);
  }

  {
    const fixture = makeSerializedRestoreFixture(createEffects, createGuard);
    const restoreMeta = fixture.save._restoreMeta;
    fixture.bus.on('save:restoring', ({ slot }) => {
      if (slot === 'outer-load-error') fixture.save.loadEnvelope(fixture.envelopeFor('winner-load'), 'winner-load');
    });
    fixture.save._restoreMeta = (meta) => {
      if (meta.route === 'outer-load-error') throw new Error('superseded outer load error');
      restoreMeta(meta);
    };
    let result = null;
    assert.doesNotThrow(() => {
      result = fixture.save.loadEnvelope(fixture.envelopeFor('outer-load-error'), 'outer-load-error');
    }, 'a successful queued load must suppress the superseded outer destructive error');
    assert.equal(result, true);
    assert.deepEqual(fixture.snapshot(), {
      route: 'winner-load', mode: 'loading', timeScale: 0, flights: 0, closes: 0,
      saveErrors: 0, gameFailures: 0, toasts: 0,
    });
    fixture.gateFor('winner-load').resolve();
    await settlePromises();
    assert.deepEqual(fixture.snapshot(), {
      route: 'winner-load', mode: 'flight', timeScale: 1, flights: 1, closes: 1,
      saveErrors: 0, gameFailures: 0, toasts: 0,
    });
  }

  {
    const fixture = makeSerializedRestoreFixture(createEffects, createGuard);
    fixture.bus.on('save:restoring', ({ slot }) => {
      if (slot === 'outer-new-game-error') fixture.requestNewGame('winner-new-game');
    });
    fixture.save._restoreMeta = () => { throw new Error('superseded outer new-game error'); };
    let result = null;
    assert.doesNotThrow(() => {
      result = fixture.save.loadEnvelope(fixture.envelopeFor('outer-new-game-error'), 'outer-new-game-error');
    }, 'a queued New Game must suppress the superseded outer destructive error');
    assert.equal(result, true);
    assert.deepEqual(fixture.snapshot(), {
      route: 'winner-new-game', mode: 'loading', timeScale: 0, flights: 0, closes: 0,
      saveErrors: 0, gameFailures: 0, toasts: 0,
    });
  }

  {
    const fixture = makeSerializedRestoreFixture(createEffects, createGuard);
    fixture.bus.on('save:restoring', ({ slot }) => {
      if (slot === 'outer-envelope-error') fixture.requestNewGame('winner-envelope-new-game');
    });
    fixture.save._restoreMeta = () => { throw new Error('superseded envelope restore error'); };
    const loaded = fixture.save.loadEnvelope({
      fmt: 'spaceface-save',
      version: fixture.state.meta.version,
      data: fixture.dataFor('outer-envelope-error'),
    }, 'outer-envelope-error');
    assert.equal(loaded, true,
      'loadEnvelope must report success when its destructive error was superseded by a newer route');
    assert.deepEqual(fixture.snapshot(), {
      route: 'winner-envelope-new-game', mode: 'loading', timeScale: 0, flights: 0, closes: 0,
      saveErrors: 0, gameFailures: 0, toasts: 0,
    });
  }

  {
    const fixture = makeSerializedRestoreFixture(createEffects, createGuard);
    fixture.bus.on('save:restoring', ({ slot }) => {
      if (slot === 'outer-failed-winner') {
        fixture.save.loadEnvelope(fixture.envelopeFor('failed-winner'), 'failed-winner');
      }
    });
    fixture.save._restoreMeta = (meta) => { throw new Error(`${meta.route} destructive error`); };
    const originalError = console.error;
    console.error = () => {};
    let result = null;
    try {
      assert.doesNotThrow(() => {
        result = fixture.save.loadEnvelope(fixture.envelopeFor('outer-failed-winner'), 'outer-failed-winner');
      }, 'a failed winning callback must still suppress the superseded outer error');
    } finally {
      console.error = originalError;
    }
    assert.equal(result, true);
    assert.deepEqual(fixture.events.filter((entry) => entry.type === 'save:error').map((entry) => entry.payload), [
      { slot: 'failed-winner', reason: 'load_failed', rollback: 'not_needed', error: 'failed-winner destructive error' },
    ], 'only the winning queued load may surface its own error channel');
    assert.equal(fixture.events.filter((entry) => entry.type === 'toast').length, 0);
  }

  {
    const fixture = makeSerializedRestoreFixture(createEffects, createGuard);

    fixture.bus.on('save:restoring', ({ slot }) => {
      if (slot === 'outer-error') fixture.save.deferRunTransition(() => { throw new Error('queued error'); });
    });
    fixture.save._restoreMeta = () => { throw new Error('outer restore error'); };
    const originalError = console.error;
    console.error = () => {};
    let result = null;
    try {
      assert.doesNotThrow(() => {
        result = fixture.save.loadEnvelope(fixture.envelopeFor('outer-error'), 'outer-error');
      }, 'a newer queued callback makes the older destructive error superseded');
    } finally {
      console.error = originalError;
    }
    assert.equal(result, true);
    assert.deepEqual(fixture.events.filter((entry) => entry.type === 'save:error')
      .map((entry) => entry.payload), [{ reason: 'deferred_transition_failed' }],
    'winning queued callback errors must surface only through their own slot-neutral save error path');
  }
}

// Exercise the real save owner and entity factory through flight admission.
function spawnFixtureEntity(state, spec) {
  const entity = makeEntity({ ...spec, id: allocateEntityId(state) });
  state.entities.set(entity.id, entity);
  state.entityList.push(entity);
  return entity;
}

function makeSerializedRestoreFixture(createEffects, createGuard) {
  const state = createGameState(7);
  state.mode = 'flight';
  state.fixtureRoute = 'initial';
  const effects = createEffects(state);
  const guard = createGuard();
  const rawBus = createBus();
  const events = [];
  const bus = {
    ...rawBus,
    emit(type, payload = {}) {
      events.push({ type, payload });
      rawBus.emit(type, payload);
    },
  };
  const gates = new Map();
  const finalizerStarts = [];
  const timeline = [];
  let flights = 0;
  let closes = 0;
  let newGameStarts = 0;

  bus.on('ui:closeAll', () => { closes += 1; });

  const save = Object.create(saveDefinition);
  save.state = state;
  save.bus = bus;
  save.registry = { get() { return null; } };
  save._restoring = false;
  save._pendingRunTransition = null;
  save._restoreSequence = 0;
  save._lastAutosaveAt = 0;
  save._lastAutosavePlaytime = 0;
  save.helpers = {
    spawnEntity(spec) { return spawnFixtureEntity(state, spec); },
    beginLoadedGameTransition() { return guard.begin('load'); },
    finalizeLoadedGame({ slot, transitionToken }) {
      finalizerStarts.push(slot);
      timeline.push(`finalizer:${slot}`);
      state.mode = 'loading';
      effects.set('runtime:loading', { scale: 0 });
      const gate = gateFor(slot);
      return gate.promise.then(
        () => {
          if (!guard.isCurrent(transitionToken)) return { stale: true };
          guard.commit(transitionToken, () => {
            state.mode = 'flight';
            effects.clear('runtime:loading');
            flights += 1;
            bus.emit('ui:closeAll', { slot });
          });
          return { stale: false };
        },
        (error) => {
          if (!guard.isCurrent(transitionToken)) return { stale: true };
          state.mode = 'menu';
          effects.set('runtime:start-failed', { scale: 0 });
          effects.clear('runtime:loading');
          bus.emit('game:startFailed', { error: error.message });
          bus.emit('toast', { kind: 'error' });
          throw error;
        },
      );
    },
  };

  for (const method of [
    '_clearMissionRuntimeForRestore', '_clearEntities', '_restorePlayer', '_restoreCargo',
    '_applySavedVitals', '_applySavedPose', '_spawnPersistentEntities',
    '_clearStaleTargets', '_restoreCombat', '_restoreMissions', '_restoreScenario',
    '_restoreAutomation', '_restoreCrafting', '_restoreFlight', '_restoreNav',
    '_reconcileFlightReadyAfterLoad',
  ]) save[method] = () => {};
  save._restoreMeta = (meta) => {
    state.fixtureRoute = meta.route;
    timeline.push(`restore:${meta.route}`);
  };
  save._restoreSettings = (settings) => { state.fixtureSettingsRoute = settings.route; };
  save._callDeserialize = () => {};

  function gateFor(slot) {
    if (!gates.has(slot)) gates.set(slot, deferred());
    return gates.get(slot);
  }

  function dataFor(route) {
    return {
      meta: { route }, player: {}, cargo: {}, economy: {}, factions: {}, world: {},
      entities: {
        simTime: 8,
        tick: 9,
        persistent: [],
        player: {
          type: 'ship',
          pos: { x: 0, z: 0 },
          vel: { x: 0, z: 0 },
          data: { defId: 'ship_kestrel' },
        },
      },
      missions: {}, scenario: {},
      automation: {}, crafting: {}, sectorSim: {}, claims: {}, flight: {}, nav: {},
      // Envelope prepare validates every registered section (runIds added by
      // d895f56d6a LIFE-15; barkDirector/pirate sections accept null).
      runIds: { claim: 1, lineage: 1, module: '1', rock: 1 },
      barkDirector: null, pirateParley: null, pirateDisengage: null, pirateRumor: null,
      settings: { route },
    };
  }

  function envelopeFor(route) {
    return { fmt: 'spaceface-save', version: state.meta.version, data: dataFor(route) };
  }

  function requestNewGame(route) {
    const start = () => {
      guard.begin(`new-game:${route}`);
      newGameStarts += 1;
      state.fixtureRoute = route;
      state.mode = 'loading';
      effects.reset();
      effects.set('runtime:loading', { scale: 0 });
      timeline.push(`new-game:${route}`);
    };
    if (save.deferRunTransition(start)) return { queued: true, route };
    start();
    return { queued: false, route };
  }

  function snapshot() {
    return {
      route: state.fixtureRoute,
      mode: state.mode,
      timeScale: state.timeScale,
      flights,
      closes,
      saveErrors: events.filter((entry) => entry.type === 'save:error').length,
      gameFailures: events.filter((entry) => entry.type === 'game:startFailed').length,
      toasts: events.filter((entry) => entry.type === 'toast').length,
    };
  }

  return {
    state, effects, guard, bus, events, save, dataFor, envelopeFor, gateFor, requestNewGame, snapshot,
    finalizerStarts, timeline,
    get newGameStarts() { return newGameStarts; },
  };
}

function makeSaveFixture(createEffects, finalizeLoadedGame = null) {
  const state = createGameState(6);
  state.mode = 'flight';
  const effects = createEffects(state);
  const events = [];
  const bus = {
    emit(type, payload = {}) { events.push({ type, payload }); },
  };
  const save = Object.create(saveDefinition);
  save.state = state;
  save.bus = bus;
  save.helpers = {
    spawnEntity(spec) { return spawnFixtureEntity(state, spec); },
    ...(finalizeLoadedGame ? { finalizeLoadedGame } : {}),
  };
  save.registry = { get() { return null; } };
  save._restoring = false;
  save._lastAutosaveAt = 0;
  save._lastAutosavePlaytime = 0;
  for (const method of [
    '_restoreMeta', '_clearMissionRuntimeForRestore', '_clearEntities', '_restorePlayer',
    '_restoreCargo', '_applySavedVitals', '_applySavedPose',
    '_spawnPersistentEntities', '_clearStaleTargets', '_restoreCombat', '_restoreMissions',
    '_restoreScenario', '_restoreAutomation', '_restoreCrafting', '_restoreFlight', '_restoreNav',
    '_restoreSettings', '_reconcileFlightReadyAfterLoad',
  ]) save[method] = () => {};
  save._callDeserialize = () => {};
  const data = {
    meta: {}, player: {}, cargo: {}, economy: {}, factions: {}, world: {},
    entities: {
      simTime: 8,
      tick: 9,
      persistent: [],
      player: {
        type: 'ship',
        pos: { x: 0, z: 0 },
        vel: { x: 0, z: 0 },
        data: { defId: 'ship_kestrel' },
      },
    }, missions: {}, scenario: {},
    automation: {}, crafting: {}, sectorSim: {}, claims: {}, flight: {}, nav: {}, settings: {},
    // Envelope prepare validates every registered section (see serialized fixture).
    runIds: { claim: 1, lineage: 1, module: '1', rock: 1 },
    barkDirector: null, pirateParley: null, pirateDisengage: null, pirateRumor: null,
  };
  const envelope = { fmt: 'spaceface-save', version: state.meta.version, data };
  return { state, effects, events, bus, save, data, envelope };
}

function testTimeScaleWriterAudit(scan) {
  const malicious = `
state.timeScale = 0;
state['timeScale'] += 0.1;
state["timeScale"] ??= 1;
state[\`timeScale\`]--;
++state.timeScale;
delete state['timeScale'];
Object.assign(state, { timeScale: 0 });
Object.assign(state, { ['timeScale']: 0 });
Reflect.set(state, 'timeScale', 0);
Object.defineProperty(state, "timeScale", { value: 0 });
Object.defineProperties(state, { timeScale: { value: 0 } });
Object.defineProperties(state, { ['timeScale']: { value: 0 } });
const apply = \`(() => { state.timeScale = 0; })()\`;
const applyInterpolated = \`(() => { state.timeScale = \${value}; })()\`;
[state.timeScale] = [0];
({ x: state.timeScale } = { x: 0 });
for (state.timeScale of [0]) {}
for (state.timeScale in { 0: true }) {}
Object['assign'](state, { timeScale: 0 });
Object['defineProperty'](state, 'timeScale', { value: 0 });
Object['defineProperties'](state, { timeScale: { value: 0 } });
Reflect['set'](state, 'timeScale', 0);
Reflect['defineProperty'](state, 'timeScale', { value: 0 });
const escapedApply = \`(() => { state.time\\u0053cale = 0; })()\`;
`;
  const findings = scan(malicious, 'fixture/malicious.mjs');
  assert.equal(findings.length, 24,
    `writer audit must catch every mutation fixture; got ${findings.map((finding) => finding.kind).join(', ')}`);
  assert(findings.every((finding) => finding.file === 'fixture/malicious.mjs'));
  assert(findings.every((finding) => Number.isInteger(finding.line) && finding.line > 0));
  assert(findings.every((finding) => Number.isInteger(finding.column) && finding.column > 0));
  const embedded = findings.find((finding) => finding.snippet.includes('const apply'));
  assert.equal(embedded && embedded.line, 14,
    'executable template-string findings must retain the usable outer source line');
  const interpolated = findings.find((finding) => finding.snippet.includes('applyInterpolated'));
  assert.equal(interpolated && interpolated.line, 15,
    'interpolated executable templates must preserve and audit raw code around substitutions');
  const escapedIdentifier = findings.find((finding) => finding.snippet.includes('escapedApply'));
  assert.equal(escapedIdentifier && escapedIdentifier.line, 25,
    'statically resolvable identifier escapes in executable templates must retain outer diagnostics');

  const benign = `
const scale = state.timeScale;
if (state.timeScale === 0) consume(scale);
const snapshot = { timeScale: state.timeScale };
const key = 'timeScale';
Object.assign(state, { playbackRate: 0.5 });
Object.assign({ timeScale: 1 }, patch);
const [arrayRead] = [state.timeScale];
const { x: objectRead } = { x: state.timeScale };
for (const read of [state.timeScale]) consume(read);
Object['merge'](state, { timeScale: 0 });
Reflect['get'](state, 'timeScale');
Object['defineProperty'](state, 'playbackRate', { value: 1 });
const escapedSpaceProgram = \`(() => { const value = 1;\\u0020return value; })()\`;
Reflect.get(state, 'timeScale');
Object.defineProperty(state, 'playbackRate', { value: 1 });
`;
  assert.deepEqual(scan(benign, 'fixture/benign.mjs'), [],
    'writer audit must allow reads, equality checks, strings, and unrelated object writes');
}

function testDiagnosticTimeScaleCopies(auditWriters) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'time-scale-writers-'));
  try {
    fs.mkdirSync(path.join(root, 'src/core'), { recursive: true });
    fs.mkdirSync(path.join(root, 'scripts'));
    fs.writeFileSync(path.join(root, 'src/core/frameTruth.js'), `
      function record(state) {
        const recorder = { frameValues: {} };
        const values = recorder.frameValues;
        values.timeScale = state.timeScale;
        const trace = {};
        trace.timeScale = state.timeScale;
        state.timeScale = 0;
      }
      function wrongAlias(state) {
        const recorder = { frameValues: state };
        const values = recorder.frameValues;
        values.timeScale = 0;
      }
      function replacedSlot(state) {
        const recorder = { frameValues: {} };
        recorder.frameValues = state;
        const values = recorder.frameValues;
        values.timeScale = 1;
      }
    `);
    fs.writeFileSync(path.join(root, 'src/core/presentationRunner.js'), `
      function present(state) {
        const frameTruthIngestScratch = {};
        const sample = frameTruthIngestScratch;
        sample.timeScale = state.timeScale;
        Reflect.set(state, 'timeScale', 0);
        function shadow(sample) { sample.timeScale = 0; }
      }
    `);

    assert.deepEqual(auditWriters(root).map(({ kind, snippet }) => [kind, snippet]), [
      ['assignment =', 'state.timeScale = 0;'],
      ['assignment =', 'values.timeScale = 0;'],
      ['assignment =', 'values.timeScale = 1;'],
      ['Reflect.set', "Reflect.set(state, 'timeScale', 0);"],
      ['assignment =', 'function shadow(sample) { sample.timeScale = 0; }'],
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function testWriterAndRuntimeContracts(auditWriters, formatFindings) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const broadGate of ['check', 'check:ci']) {
    // `check:ci` is `npm run check:ci:report` -> `node scripts/check-ci-report.mjs`, which expands
    // the package matrix. Its literal body contains no gate links at all, so this used to count 0
    // and fail. Resolve the delegation first; the ordering assertion below then still applies to the
    // real chain, which is the thing that decides what CI runs and in what order.
    const command = resolveAggregateCommand(packageJson.scripts, broadGate);
    const matches = command.match(/npm run check:time-effects/g) || [];
    assert.equal(matches.length, 1, `${broadGate} must execute check:time-effects exactly once`);
    assert.match(command, /npm run check:launch-policy && npm run check:time-effects/,
      `${broadGate} must run time-effects immediately after launch-policy`);
  }
  const writerFindings = auditWriters(root);
  assert.deepEqual(writerFindings, [],
    `time-effects service must be the sole scalar writer:\n${formatFindings(writerFindings)}`);

  const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  const newGameStart = fs.readFileSync(path.join(root, 'src/core/newGameStartTransition.js'), 'utf8');
  const effectsAt = main.indexOf('createTimeEffects(state)');
  assert(effectsAt >= 0 && effectsAt < main.indexOf('createPresentationRegistry(ctx)'),
    'main must create time-effects before registry initialization');
  assert.match(main, /ctx(?:Fields)?\s*=\s*\{[^}]*timeEffects/s, 'main context (the fields it fills into the title chunk ctx, or its own) must expose the service');
  assert.match(main, /window\.SF[^;]*timeEffects/s, 'debug surface must expose the service');
  assert.match(main, /runtime:boot-menu/);
  assert.match(main, /runtime:loading/);
  assert.match(main, /runtime:start-failed/);
  assert.match(main, /createRunTransitionGuard/);
  assert.match(main, /const runTransitionGuard = createRunTransitionGuard\(\);/,
    'boot must create one transition generation owner');
  // ORDERING, NOT SHAPE. This used to pin the concise-arrow body
  // `() => runTransitionGuard.begin('load')`, which made the assertion pass only for one spelling
  // while saying nothing about the guarantee in its own message -- and it went red the moment the
  // body legitimately grew, rather than when the invariant broke. What matters is that the load
  // token is reserved before ANY reentrant lifecycle event: bus.emit is synchronous, so a listener
  // that starts a new-game transition during the emit takes the generation first and the save
  // restore then proceeds under a token it no longer owns.
  {
    const at = main.indexOf('beginLoadedGameTransition');
    assert.ok(at !== -1, 'boot must define beginLoadedGameTransition');
    const brace = main.indexOf('{', at);
    const semi = main.indexOf(';', at);
    let body;
    if (brace !== -1 && (semi === -1 || brace < semi)) {
      let depth = 0;
      let end = brace;
      for (; end < main.length; end += 1) {
        if (main[end] === '{') depth += 1;
        else if (main[end] === '}') { depth -= 1; if (depth === 0) break; }
      }
      body = main.slice(brace, end + 1);
    } else {
      body = main.slice(at, semi === -1 ? main.length : semi + 1);
    }
    // Scan CODE, not prose. A comment in this body explains the ordering and necessarily names
    // bus.emit, so an un-stripped scan reads the explanation as the violation. That is not
    // hypothetical: it happened on the first attempt at this very assertion.
    const code = body
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
    assert.match(main, /const reserveLoadedGameTransition = \(\) => \{[\s\S]*?runTransitionGuard\.begin\('load'\)/,
      'the shared load reservation takes the guard token');
    const reserve = code.indexOf('reserveLoadedGameTransition()');
    assert.ok(reserve !== -1, 'save restore must reserve a load token');
    const emit = code.indexOf('bus.emit');
    assert.ok(emit === -1 || reserve < emit,
      'save restore must reserve its load token before reentrant lifecycle events');
  }
  assert.match(
    main,
    // The worker wait owns the token before any ready callback can start the world.
    /bus\.on\('game:new',[\s\S]*const startWhenSimLaneReady[\s\S]*runTransitionGuard\.claimNewGame\([\s\S]*startNewGameTransition\(token, null, replayToken\)[\s\S]*registry\.get\('save'\)[\s\S]*deferRunTransition\(startWhenSimLaneReady\)[\s\S]*startWhenSimLaneReady\(\)/,
    'the entire new-game token/start operation must serialize behind an active save restore',
  );
  assert((main.match(/runTransitionGuard\.isCurrent\(transitionToken\)/g) || []).length >= 7,
    'main must check transition ownership after every readiness await and in both failure paths');
  const guardedCommits = (main.match(/runTransitionGuard\.commit\(transitionToken/g) || []).length
    + (newGameStart.match(/guard\.commit\(token/g) || []).length;
  assert(guardedCommits >= 2,
    'new-game and load success must commit through the one-shot guard');
  assert.match(main, /catch \(error\)[\s\S]*failGameStart\([^;]+;[\s\S]*throw error;/,
    'loaded-game visual startup failure must be surfaced and rethrown to save');

  const saveSource = fs.readFileSync(path.join(root, 'src/save/saveSystem.js'), 'utf8');
  // testSerializedRestoreTransitions exercises validation, latest-wins queueing, and drain order.
  const restoreEntry = saveSource.search(/\b_restore\(data,\s*slot(?:,\s*options\s*=\s*\{\})?\)\s*\{/);
  const nestedGuard = saveSource.indexOf('if (this._restoring)', restoreEntry);
  const tokenReservation = saveSource.indexOf('beginLoadedGameTransition', restoreEntry);
  assert(restoreEntry >= 0 && nestedGuard > restoreEntry && nestedGuard < tokenReservation,
    'nested restore must queue before reserving a token or entering destructive lifecycle work');
  assert(saveSource.indexOf('beginLoadedGameTransition') < saveSource.indexOf("this.bus.emit('save:restoring'"),
    'validated restore must reserve the transition token before save:restoring can reenter');
  assert.match(
    saveSource,
    /const finalizerPayload\s*=\s*transitionToken\s*\?\s*\{\s*slot,\s*transitionToken\s*\}\s*:\s*\{\s*slot\s*\};[\s\S]*finalizeLoadedGame\(finalizerPayload\)/,
    'save must pass the restore-start token into the authored-visual finalizer when the runtime transition hook is installed',
  );
  assert.match(saveSource, /if \(!this\._pendingRunTransition\)\s*(?:\{\s*)?this\.bus\.emit\('settings:changed'/,
    'a superseded restore must not publish stale settings effects before its queued route drains');

  const probe = fs.readFileSync(path.join(root, 'scripts/probe-performance-profile.mjs'), 'utf8');
  assert.match(probe, /probe:performance-profile/);
  assert.doesNotMatch(probe, /VARIANT_RESTORE__\.timeScale/,
    'performance probe must not snapshot or restore the scalar directly');
}

async function settlePromises() {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function installDomFixture() {
  const elements = new Map();
  class FakeClassList {
    constructor() { this.values = new Set(); }
    add(...values) { values.forEach((value) => this.values.add(value)); }
    remove(...values) { values.forEach((value) => this.values.delete(value)); }
    contains(value) { return this.values.has(value); }
    toggle(value, force) {
      if (force === undefined) force = !this.values.has(value);
      if (force) this.values.add(value); else this.values.delete(value);
      return force;
    }
  }
  class FakeElement {
    constructor(tagName = 'div') {
      this.tagName = String(tagName).toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.style = {};
      this.dataset = {};
      this.classList = new FakeClassList();
      this.attributes = new Map();
      this.hidden = false;
      this.disabled = false;
      this.isConnected = true;
      this.inert = false;
      this.id = '';
    }
    appendChild(child) { child.parentNode = this; this.children.push(child); if (child.id) elements.set(child.id, child); return child; }
    addEventListener() {}
    removeEventListener() {}
    querySelectorAll() { return []; }
    querySelector() { return null; }
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
    removeAttribute(name) { this.attributes.delete(name); }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    contains(candidate) { for (let node = candidate; node; node = node.parentNode) if (node === this) return true; return false; }
    focus() { document.activeElement = this; }
    blur() { if (document.activeElement === this) document.activeElement = document.body; }
    getContext() {
      return {
        clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
        createRadialGradient() { return { addColorStop() {} }; },
        createLinearGradient() { return { addColorStop() {} }; },
        set globalCompositeOperation(_value) {},
      };
    }
  }
  const body = new FakeElement('body');
  const head = new FakeElement('head');
  const screens = new FakeElement('div'); screens.id = 'screens'; elements.set('screens', screens); body.appendChild(screens);
  const backdrop = new FakeElement('div'); backdrop.id = 'modal-backdrop'; elements.set('modal-backdrop', backdrop); body.appendChild(backdrop);
  const hud = new FakeElement('div'); hud.id = 'hud'; elements.set('hud', hud); body.appendChild(hud);
  globalThis.document = {
    body, head, activeElement: body,
    getElementById(id) { return elements.get(id) || null; },
    createElement(tagName) { return new FakeElement(tagName); },
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.window = { innerWidth: 1920, innerHeight: 1080, addEventListener() {}, removeEventListener() {} };
  globalThis.requestAnimationFrame = (callback) => { callback(0); return 1; };
  globalThis.cancelAnimationFrame = () => {};
}
