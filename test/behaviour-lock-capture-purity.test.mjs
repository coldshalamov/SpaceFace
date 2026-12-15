import test from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { watchReplayCaptures } from '../scripts/lib/replayCapture.mjs';
import { checkPaceFloor, checkRestart, replayCheckpoint } from '../scripts/engine/behaviour-lock.mjs';
import { createGameState } from '../src/core/gameState.js';
import { paceAssistTarget } from '../src/core/flightPacing.js';

test('a clean Adventure save passes and a live write names the replay, tick and first path', async t => {
  const host = await bootSimHost({ seed: 73311 });
  t.after(() => host.dispose());
  await host.enterFlight({ steps: 3 });
  const save = host.registry.get('save');
  const guard = watchReplayCaptures(host, 'adv-test');
  assert.equal(guard.serialize('behaviour-lock').data.player.credits, host.state.player.credits);
  const read = save.serializeData;
  t.after(() => { save.serializeData = read; });
  save.serializeData = function () {
    const data = read.call(this);
    host.state.player.credits++;
    host.state.story.ambientTimerS++;
    return data;
  };
  const error = /adv-test tick 3: behaviour-lock capture changed state\.player\.credits/;
  assert.throws(() => guard.serialize('behaviour-lock'), error);
  assert.throws(() => guard.finish(), error);

  const scoped = watchReplayCaptures(host, 'adv-test');
  const known = { todo: 'LIFE-29', tick: 3, path: 'state.player' };
  assert.throws(() => scoped.serialize('behaviour-lock', known), /changed state\.story\.ambientTimerS/);
  assert.throws(() => scoped.finish(), /changed state\.story\.ambientTimerS/);
});

test('a restore cannot hide a write made only while capturing its rollback copy', async t => {
  const host = await bootSimHost({ seed: 73311 });
  t.after(() => host.dispose());
  await host.enterFlight({ steps: 3 });
  const save = host.registry.get('save');
  const guard = watchReplayCaptures(host, 'adv-rollback');
  const read = save.serializeData;
  t.after(() => { save.serializeData = read; });
  save.serializeData = function () {
    const data = read.call(this);
    if (this._rollbackCaptureActive) host.state.player.credits++;
    return data;
  };
  const envelope = guard.serialize('behaviour-lock');
  assert.equal((await host.reload(envelope)).ok, true);
  assert.throws(() => guard.finish(), /adv-rollback tick 3: rollback capture changed state\.player\.credits/);
});

test('the production autosave queue cannot swallow a write to a live hull', async t => {
  const host = await bootSimHost({ seed: 73311 });
  t.after(() => host.dispose());
  await host.enterFlight({ steps: 3 });
  const save = host.registry.get('save');
  const guard = watchReplayCaptures(host, 'adv-auto');
  const tasks = [];
  const schedule = save._scheduleAutosaveWork;
  const plan = save._saveCapturePlan;
  t.after(() => { save._scheduleAutosaveWork = schedule; save._saveCapturePlan = plan; });
  save._scheduleAutosaveWork = task => tasks.push(task);
  save._saveCapturePlan = function () {
    const rows = plan.call(this);
    const player = rows.find(([key]) => key === 'player');
    const read = player[1];
    player[1] = () => {
      host.state.entities.get(host.state.playerId).hull--;
      return read();
    };
    return rows;
  };
  assert.equal(save.requestAutosave('interval'), true);
  const error = /adv-auto tick 3: autosave capture changed state\.entities\[\d+\]\.hull/;
  await assert.rejects(async () => {
    while (tasks.length) await tasks.shift()();
  }, error);
  assert.throws(() => guard.finish(), error);
});

test('Again rejects a stale timer and checks population and ordered events independently', () => {
  const cold = replayCheckpoint(createGameState(73311), 300, 123, 4);
  const retry = createGameState(73311);
  const compare = (point, rule = {}) => checkRestart('swarm-restart', cold, point, rule);
  assert.equal(compare(replayCheckpoint(retry, 700, 123, 4)), null);
  retry.story.ambientTimerS += 1;
  const stale = replayCheckpoint(retry, 700, 123, 4);
  assert.throws(() => compare(stale), /swarm-restart tick 700: Again differs from cold start after 300 ticks \(state\)/);
  assert.match(compare(stale, { todo: 'LIFE-43' }), /^TODO LIFE-43:/);
  retry.story.ambientTimerS = 0;
  assert.throws(() => compare(replayCheckpoint(retry, 700, 456, 4)), /\(events\)/);
  retry.entityList.push({ id: 1, type: 'ship', team: 1, alive: true });
  assert.throws(() => compare(replayCheckpoint(retry, 700, 123, 4)), /pop/);
});

test('the replay samples 1 below three hostiles and 0.88 at 900 units without a clock write', () => {
  const player = { id: 1, alive: true, team: 0, pos: { x: 0, z: 0 } };
  const foes = [100, 200, 901].map((x, i) => ({
    id: i + 2, alive: true, type: 'ship', team: 1, data: { encounter: true }, pos: { x, z: 0 },
  }));
  const state = Object.freeze({ playerId: 1, entities: new Map([[1, player]]), entityIndex: { shipLike: [player, ...foes] } });
  const rule = { hostiles: 3, radius: 900, target: 0.88 };
  assert.equal(paceAssistTarget(state), 1);
  assert.equal(checkPaceFloor(state, rule, 'swarm-r1', 100), false);
  foes[2].pos.x = 900;
  assert.equal(paceAssistTarget(state), 0.88);
  assert.equal(checkPaceFloor(state, rule, 'swarm-r1', 200), true);
  assert.throws(() => checkPaceFloor(state, { ...rule, target: 1 }, 'swarm-r1', 200), /swarm-r1 tick 200: 3 nearby hostiles/);
});
