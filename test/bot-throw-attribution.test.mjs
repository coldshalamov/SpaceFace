import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { createBus } from '../src/core/eventBus.js';

const harnessUrl = new URL('../src/testing/bots/harness.js', import.meta.url).href;
const runtimeKey = Symbol.for('spaceface.test.bot-throw-attribution');
const hook = registerHooks({
  load(url, context, nextLoad) {
    if (url !== harnessUrl) return nextLoad(url, context);
    return { format: 'module', shortCircuit: true, source: `
      export const BOT_FRAME_DT = 1 / 60;
      export function swarmLaunchConfig() { return {}; }
      export async function bootHeadlessGame() { return globalThis[Symbol.for(${JSON.stringify(Symbol.keyFor(runtimeKey))})]; }
      export class BotInputBridge { apply() {} drainActionReceipts() {} releaseAll() {} }
    ` };
  },
});
const { runBotSession } = await import('../src/testing/bots/runner.js');
hook.deregister();

test('the bot scores each uninterrupted throw against the same payload and victim lives', async (t) => {
  const body = (id, occupantGeneration, type = 'asteroid', team = 0) => ({
    id, occupantGeneration, type, team, alive: true, pos: { x: 0, z: 0 }, vel: { x: 100, z: 0 }, radius: 12,
    data: team === 1 ? { ai: { hostileTeams: [0] } } : {},
  });
  const entities = ['A', 'B', 'C', 'D', 'E', 'F'].map((id, i) => body(id, 10 + i));
  entities.push(body('pilot', 1, 'ship'), body('hostile', 2, 'ship', 1), body('wall', 3, 'station'));
  const state = {
    mode: 'flight', tick: 0, simTime: 0, playerId: 'pilot',
    entities: new Map(entities.map(e => [e.id, e])), entityList: entities,
  };
  const bus = createBus();
  const release = (id, stamped = true) => bus.emit('massline:throw', {
    payloadId: id, payloadSpeed: 100,
    ...(stamped ? { payloadGeneration: state.entities.get(id).occupantGeneration } : {}),
  });
  const contact = (id, victimId, fields = {}) => bus.emit('tether:whipImpact', {
    targetId: id, targetGeneration: state.entities.get(id).occupantGeneration,
    victimId, victimGeneration: state.entities.get(victimId).occupantGeneration,
    tick: state.tick, slung: true, rating: 'solid', ...fields,
  });
  const relatch = targetId => bus.emit('tether:latched', { sourceId: 'pilot', targetId });
  const tape = new Map([
    [1, () => release('A')],
    [20, () => relatch('A')],
    [30, () => release('A')],
    [35, () => contact('A', 'hostile')],
    [40, () => release('B')],
    [50, () => relatch('B')],
    [55, () => contact('B', 'wall')],
    [60, () => release('C')],
    [62, () => state.entities.set('C', body('C', 112))],
    [65, () => contact('C', 'hostile')],
    [70, () => release('D')],
    [75, () => contact('D', 'wall')],
    [79, () => release('E', false)],
    [83, () => contact('E', 'hostile', { targetGeneration: undefined, victimGeneration: undefined, slung: undefined })],
    [86, () => release('F')],
    [88, () => contact('F', 'wall', { slung: false })],
    [90, () => contact('F', 'hostile', { victimGeneration: 99 })],
    [95, () => bus.emit('entity:killed', { id: 'hostile', type: 'ship', killerId: 'pilot' })],
  ]);
  globalThis[runtimeKey] = {
    state, bus, dispose() {},
    step() {
      state.tick++;
      state.simTime = state.tick / 60;
      tape.get(state.tick)?.();
    },
  };
  t.after(() => { delete globalThis[runtimeKey]; });
  const result = await runBotSession({
    difficulty: 'easy', maxTicks: 210,
    instrumentation({ bot }) { bot.decide = () => ({}); },
  });
  const score = result.throwHitWithin2s;
  assert.equal(score.qualifiedReleases, 7);
  assert.equal(score.hits, 2);
  assert.deepEqual(score.causes, { blocked: 1, noTarget: 0, outsideWindow: 4, targetMoved: 0 });
  assert.deepEqual(score.misses.map(row => [row.payloadId, row.cause]), [
    ['A', 'outsideWindow'], ['B', 'outsideWindow'], ['C', 'outsideWindow'],
    ['D', 'blocked'], ['F', 'outsideWindow'],
  ]);
  assert.equal(score.misses[0].releaseFrame.tick, 1);
  assert.deepEqual(score.misses[0].releaseFrame.payload.pos, { x: 0, z: 0 });
  assert.equal(score.misses[0].releaseFrame.player.id, 'pilot');
  assert.equal(result.kills.events.length, 1);
  assert.equal(result.kills.events[0].frame.tick, 95);
  assert.equal(result.kills.events[0].frame.victim.id, 'hostile');
  assert.equal(result.kills.events[0].frame.player.id, 'pilot');
  assert.deepEqual(result.deaths, []);
});
