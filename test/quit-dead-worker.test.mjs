import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createBus } from '../src/core/eventBus.js';
import { installSimCommandSink } from '../src/core/simLaneCommands.js';
import { firstDrainFailure, simLaneQuitShortcut } from '../src/core/simLaneLaunchWait.js';
import { createLaneSystemFacade } from '../src/runtime/laneSystemFacades.js';

test('Quit answers at once when the worker is closed or never became ready', () => {
  const closed = simLaneQuitShortcut({ hasLane: true, isClosed: () => true, readyOk: true });
  assert.deepEqual(closed, { ok: true, reason: 'sim-lane-unavailable' });
  const silent = simLaneQuitShortcut({ hasLane: true, isClosed: () => false, readyOk: false });
  assert.equal(silent.ok, true);
});

test('healthy worker keeps the normal save-on-quit path', () => {
  assert.equal(simLaneQuitShortcut({ hasLane: true, isClosed: () => false, readyOk: true }), null);
  assert.equal(simLaneQuitShortcut({ hasLane: false, readyOk: false }), null);
});

test('main.js asks the shortcut before the save owner and records readiness', () => {
  const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const h = src.indexOf('onPrepareQuit?.(async');
  assert.ok(h > 0);
  const body = src.slice(h, h + 900);
  assert.ok(body.indexOf('simLaneQuitShortcut') > -1 && body.indexOf('simLaneQuitShortcut') < body.indexOf("get?.('save')"));
  // Readiness recording is behavioural now (simulation.readyOk getter forwarded at the
  // shortcut call site above); the old `simLaneReadyOk = true` spelling pin is retired.
});

// The shared scan behind both quit paths: in the live lane drainSaveCommand
// runs it on the writer drain receipts, and the no-lane branch in main.js
// runs it on the very same pageSaveHost.drain() array. Only this barrier's
// returned rows count — settled history is never re-judged.
test('firstDrainFailure condemns only failed mutations and the unscoped barrier row', () => {
  assert.equal(firstDrainFailure(undefined), null);
  assert.equal(firstDrainFailure(null), null);
  assert.equal(firstDrainFailure([]), null);
  assert.equal(firstDrainFailure([{ op: 'write', ok: true }]), null);
  assert.equal(firstDrainFailure([{ op: 'read', ok: false, reason: 'save_worker_failed' }]), null);
  assert.equal(firstDrainFailure([{ op: 'list', ok: false }]), null);
  assert.deepEqual(
    firstDrainFailure([{ op: 'read', ok: false }, { op: 'write', ok: false, reason: 'quota' }]),
    { ok: false, reason: 'quota' });
  assert.deepEqual(firstDrainFailure([{ op: 'delete', ok: false }]),
    { ok: false, reason: 'pending-save-failed' });
  assert.deepEqual(firstDrainFailure([{ op: 'erase', ok: false, reason: '' }]),
    { ok: false, reason: 'pending-save-failed' });
  assert.deepEqual(firstDrainFailure([{ ok: false, reason: 'save_worker_failed' }]),
    { ok: false, reason: 'save_worker_failed' });
  assert.deepEqual(firstDrainFailure([{ ok: false }]), { ok: false, reason: 'pending-save-failed' });
  assert.deepEqual(firstDrainFailure([null, { op: 'write', ok: false, reason: 'disk' }]),
    { ok: false, reason: 'disk' });
  // Typed non-file receipts carry a type but no op (saveWorkerEntry accepts
  // restore_prepare / encode / validate / peek / prepare_legacy op-less):
  // their failure belongs to their owner, like a failed read — never a
  // barrier refusal. Only the typeless barrier literal keeps that bucket.
  assert.equal(firstDrainFailure([{ type: 'restore_prepare', ok: false, reason: 'x' }]), null);
  assert.equal(firstDrainFailure([{ type: 'restore_prepare_meta', ok: false }]), null);
  assert.equal(firstDrainFailure([{ type: 'encode_finish', ok: false, reason: 'missing_encode_session' }]), null);
  assert.equal(firstDrainFailure([{ type: 'peek_card_data', ok: false, reason: 'parse_failed' }]), null);
  assert.equal(firstDrainFailure([{ type: 'prepare_legacy', ok: false }]), null);
  assert.deepEqual(firstDrainFailure([{ ok: false, reason: 'save_worker_failed' }]),
    { ok: false, reason: 'save_worker_failed' });
  // Real file receipts are typed too ({type:'file', op}) — the mutation op is
  // judged first regardless of type, while a typed file read still skips.
  assert.deepEqual(firstDrainFailure([{ type: 'file', op: 'write', ok: false, reason: 'quota' }]),
    { ok: false, reason: 'quota' });
  assert.deepEqual(firstDrainFailure([{ type: 'file', op: 'delete', ok: false }]),
    { ok: false, reason: 'pending-save-failed' });
  assert.equal(firstDrainFailure([{ type: 'file', op: 'read', ok: false, reason: 'save_worker_failed' }]), null);
  // A typed skip does not mask a later real failure in the same barrier.
  assert.deepEqual(firstDrainFailure([
    { type: 'restore_prepare', ok: false, reason: 'x' },
    { ok: false, reason: 'save_worker_failed' },
  ]), { ok: false, reason: 'save_worker_failed' });
});

const flushTurn = () => new Promise(setImmediate);

function track(promise) {
  const row = { settlements: 0, value: null, promise: null };
  row.promise = Promise.resolve(promise).then(
    value => { row.settlements++; row.value = value; },
    error => { row.settlements++; throw error; });
  row.promise.catch(() => {});
  return row;
}

// Live-lane rig: the real bus and an installed sink. The quit rpc is admitted
// at once and the matching save:durabilitySettled success is emitted on the
// bus — then the writer drain behind drainSaveCommand is held at a gate the
// test releases with chosen receipts, so a failure landing after the success
// event is exactly what the quit answer must judge.
function quitRig(t) {
  const bus = createBus();
  const admissions = [];
  const uninstall = installSimCommandSink((descriptor) => {
    admissions.push(descriptor);
    if (descriptor.kind === 'rpc') {
      const { token } = descriptor.args;
      queueMicrotask(() => bus.emit('save:durabilitySettled', { token, ok: true }));
      return Promise.resolve({ ok: true, result: { ok: true } });
    }
    return Promise.resolve({ ok: true });
  });
  t.after(() => uninstall());
  const drain = { rows: [], gate: null };
  const save = createLaneSystemFacade({
    bus,
    state: {},
    helpers: {
      drainSaveWriter: async () => {
        drain.gate?.started.resolve();
        return drain.gate ? drain.gate.release.promise : drain.rows;
      },
    },
  })('save');
  return { bus, save, admissions, drain };
}

async function gatedQuit(rig, rows) {
  const gate = { started: Promise.withResolvers(), release: Promise.withResolvers() };
  rig.drain.gate = gate;
  const attempt = track(rig.save.prepareForQuit());
  await gate.started.promise;
  await flushTurn();
  assert.equal(attempt.settlements, 0, 'the durability success alone does not settle the quit');
  gate.release.resolve(rows);
  rig.drain.gate = null;
  await attempt.promise;
  return attempt.value;
}

test('a write failing during the gated drain refuses quit after the durability success', async t => {
  const rig = quitRig(t);
  const result = await gatedQuit(rig, [{ op: 'write', ok: false, reason: 'quota' }]);
  assert.deepEqual(result, { ok: false, reason: 'quota' });
  assert.equal(rig.admissions[0].op, 'savePrepareQuit');
  assert.match(rig.admissions[0].args.token, /^save-durable-/);
});

test('a failed writer barrier refuses quit', async t => {
  const rig = quitRig(t);
  const result = await gatedQuit(rig, [{ ok: false, reason: 'save_worker_failed' }]);
  assert.deepEqual(result, { ok: false, reason: 'save_worker_failed' });
});

test('a failed read in the drain does not block quit', async t => {
  const rig = quitRig(t);
  const result = await gatedQuit(rig, [{ op: 'read', ok: false, reason: 'save_worker_failed' }]);
  assert.equal(result.ok, true);
});

test('the next attempt re-judges only its own barrier after a refusal', async t => {
  const rig = quitRig(t);
  const refused = await gatedQuit(rig, [{ op: 'write', ok: false, reason: 'quota' }]);
  assert.equal(refused.ok, false);
  rig.drain.rows = [{ op: 'write', ok: true }];
  assert.equal((await rig.save.prepareForQuit()).ok, true);
  rig.drain.rows = [];
  assert.equal((await rig.save.prepareForQuit()).ok, true);
});

// No-lane ordering in main.js: the player/page profile refusals still return
// ahead of the drain, the racing flush still runs after it, and a drain
// failure is honored instead of falling through to the shortcut success.
test('no-lane quit keeps profile refusals ahead of the drain and honors the drain failure', () => {
  const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const h = src.indexOf('onPrepareQuit?.(async');
  assert.ok(h > 0);
  const body = src.slice(h, src.indexOf("get?.('save')", h));
  const profile = body.indexOf('if (!profileResult.ok) return profileResult;');
  const page = body.indexOf('if (pageResult?.ok === false) return pageResult;');
  const drain = body.indexOf('firstDrainFailure(await pageSaveHost.drain())');
  const racing = body.indexOf('await racingProfile?.flush()');
  const drainReturn = body.indexOf('if (drainFailure) return drainFailure;');
  assert.ok(profile > -1 && page > profile && drain > page && racing > drain && drainReturn > racing,
    'profile and page refusals return before the drain; racing still flushes before the answer');
  assert.match(body, /return racingResult\?\.ok === false \? racingResult : noLane;/);
});
