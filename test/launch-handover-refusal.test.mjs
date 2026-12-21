import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import { SimWorkerHost } from '../src/runtime/simWorkerChannel.js';
import { createLoadSession } from '../src/core/loadSession.js';
import { describeGameStartFailure, launchHandOverError } from '../src/core/newGameStartTransition.js';

// The packaged Swarm smoke failed its first launch as "LAUNCH_PILOT_MISSING" while the pilot was
// fine: every refusal of the bound attempt's ready() was reported as a missing pilot. The live
// gate (SimWorkerHost.bindRun -> guard.commit) now records which clause refused, and the launch
// failure names it.
test('a refused new-game hand-over names the clause that refused it', t => {
  const guard = createRunTransitionGuard(), host = new SimWorkerHost(), bus = createBus();
  const inits = [];
  const a = host.start({ channelFactory: () => ({
    post(msg) { if (msg.kind === 'init') inits.push(msg); },
    onMessage() {}, onError() {}, terminate() {},
  }) });
  t.after(() => host.dispose());
  a.post({ kind: 'init', seq: 'title' });
  a.receive({ ...inits[0], kind: 'ready' });
  let prefixReady = false;
  host.adopt({}, () => ({
    incarnation: a.incarnation, journal: {}, close: () => a.terminate(),
    runner: { isClosed: () => a.closed, freezeForCandidate() {}, resumeFromCandidate() {}, frame: () => null,
      runPrefixReady: () => prefixReady },
  }));
  const pilot = { id: 9, occupantGeneration: 7, alive: true };
  const sectorId = 'sector_helios_prime';
  const state = { entities: new Map([[pilot.id, pilot]]), playerId: pilot.id,
    world: { currentSectorId: sectorId }, render: {}, contextRestoreSeq: null };
  const token = guard.begin();
  const roster = { incarnation: a.incarnation, attemptId: a.attemptId, playerId: pilot.id, playerGeneration: 7,
    sectorId, launchGeneration: token.generation };
  const session = createLoadSession({ generation: token.generation });
  const key = { generation: token.generation, arrival: sectorId, contextEpoch: null };
  const picture = session.beginRequirement({ ...key,
    units: [{ id: `ship:${pilot.id}`, unstampedOk: true }, { id: `sector:${sectorId}` }] });
  assert.ok(host.bindRun(guard, token, { kind: 'new-game', source: 'crucible', state, bus,
    readWorld: () => ({ roster, session, preparedRetry: false }) }));
  const entered = [];
  const commit = () => guard.commit(token, () => entered.push(token.generation));

  assert.equal(commit(), false, 'the durable turn has not landed');
  assert.equal(host.launchRefusal(token)?.clause, 'run-prefix');
  assert.equal(launchHandOverError(host.launchRefusal(token)).code, 'LAUNCH_WORKER_UNSETTLED');
  prefixReady = true;

  assert.equal(commit(), false, 'the opening picture is still owed');
  let refusal = host.launchRefusal(token);
  assert.equal(refusal.clause, 'picture');
  assert.equal(refusal.detail.reason, 'unprepared');
  assert.deepEqual(refusal.detail.pending, [`ship:${pilot.id}:pending`, `sector:${sectorId}:pending`]);
  let error = launchHandOverError(refusal);
  assert.equal(error.code, 'GPU_RESIDENCY_UNAVAILABLE', 'an unprepared picture is not a missing pilot');
  assert.equal(error.stage, 'first-picture');
  assert.match(error.message, /picture:unprepared/);
  assert.match(error.message, /ship:9:pending/);
  assert.match(describeGameStartFailure(error).text, /Retry Launch/);

  picture.completeUnit(`ship:${pilot.id}`);
  picture.completeUnit(`sector:${sectorId}`, key);
  picture.markAttached(key);
  picture.noteGpuReceipt(key);

  state.contextRestoreSeq = 1;
  assert.equal(commit(), false, 'a picture prepared under another context epoch');
  refusal = host.launchRefusal(token);
  assert.equal(refusal.clause, 'picture');
  assert.equal(refusal.detail.reason, 'key-mismatch');
  assert.equal(refusal.detail.asked.contextEpoch, 1);
  state.contextRestoreSeq = null;

  pilot.occupantGeneration = 8;
  assert.equal(commit(), false, 'the pilot was replaced after publication');
  refusal = host.launchRefusal(token);
  assert.equal(refusal.clause, 'pilot');
  assert.equal(refusal.detail.occupantGeneration, 8);
  assert.equal(launchHandOverError(refusal).code, 'LAUNCH_PILOT_MISSING');
  assert.equal(launchHandOverError(null).code, 'LAUNCH_PILOT_MISSING', 'no binding keeps the old verdict');
  pilot.occupantGeneration = 7;

  assert.equal(host.launchRefusal(guard.begin()), null, 'a refusal belongs to its own generation');
  assert.deepEqual(entered, []);
});

test('a superseded opening requirement is named at hand-over, not read as a pilot loss', t => {
  const guard = createRunTransitionGuard(), host = new SimWorkerHost(), bus = createBus();
  const inits = [];
  const a = host.start({ channelFactory: () => ({
    post(msg) { if (msg.kind === 'init') inits.push(msg); },
    onMessage() {}, onError() {}, terminate() {},
  }) });
  t.after(() => host.dispose());
  a.post({ kind: 'init', seq: 'title' });
  a.receive({ ...inits[0], kind: 'ready' });
  host.adopt({}, () => ({
    incarnation: a.incarnation, journal: {}, close: () => a.terminate(),
    runner: { isClosed: () => a.closed, freezeForCandidate() {}, resumeFromCandidate() {}, frame: () => null,
      runPrefixReady: () => true },
  }));
  const pilot = { id: 3, occupantGeneration: 2, alive: true };
  const sectorId = 'sector_helios_prime';
  const state = { entities: new Map([[pilot.id, pilot]]), playerId: pilot.id,
    world: { currentSectorId: sectorId }, render: {}, contextRestoreSeq: null };
  const token = guard.begin();
  const roster = { incarnation: a.incarnation, attemptId: a.attemptId, playerId: pilot.id, playerGeneration: 2,
    sectorId, launchGeneration: token.generation };
  const key = { generation: token.generation, arrival: sectorId, contextEpoch: null };
  let session = createLoadSession({ generation: token.generation });
  const picture = session.beginRequirement({ ...key, units: [{ id: `sector:${sectorId}` }] });
  picture.completeUnit(`sector:${sectorId}`, key);
  picture.markAttached(key);
  picture.noteGpuReceipt(key);
  assert.ok(session.preparedForRun(key.generation, key.arrival, key.contextEpoch));
  assert.equal(session.preparedForRunRefusal(key.generation, key.arrival, key.contextEpoch), null);
  assert.ok(host.bindRun(guard, token, { kind: 'new-game', source: 'crucible', state, bus,
    readWorld: () => ({ roster, session, preparedRetry: false }) }));
  const retired = session;
  session = createLoadSession({ generation: token.generation });
  retired.abort('mode-loading');
  assert.equal(guard.commit(token, () => {}), false);
  const refusal = host.launchRefusal(token);
  assert.equal(refusal.clause, 'picture');
  assert.equal(refusal.detail.reason, 'requirement-missing');
  assert.equal(retired.preparedForRunRefusal(key.generation, key.arrival, key.contextEpoch).reason, 'session-retired');
  assert.equal(launchHandOverError(refusal).code, 'GPU_RESIDENCY_UNAVAILABLE');
});
