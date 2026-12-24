import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimTestHost } from '../src/testing/simTestHost.js';
import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import { describeGameStartFailure, requireLaunchPublication, runNewGameStartTransition } from '../src/core/newGameStartTransition.js';

test('only the acknowledged launch can hand its pilot to flight', async t => {
  const prepared = [];
  const host = await createSimTestHost({ boot: null, hostOptions: {
    onWorldPrepared(state, generation) {
      prepared.push([generation, state.entities.get(state.playerId).occupantGeneration]);
    },
  } });
  t.after(() => host.dispose());
  const guard = createRunTransitionGuard();
  const entered = [];
  let discarded = 0;
  const start = (token, reply) => runNewGameStartTransition({
    guard, token,
    async prepareRun() {
      const ack = await reply;
      if (guard.isCurrent(token)) requireLaunchPublication(host.state, token, ack);
    },
    discardRun() { discarded++; },
    waitForLibrary: () => true,
    waitForVisuals: () => true,
    enterFlight() { entered.push(token.generation); },
  });
  const first = guard.begin();
  const boot = async token => {
    const reply = await host.send(0, { kind: 'mode', mode: 'loading' },
      { kind: 'rpc', id: 'boot', op: 'newGameBoot', args: { launchGeneration: token.generation, opts: { seed: 47 } } });
    const ack = reply.rpcAcks.find(row => row.id === 'boot');
    assert.equal(ack.ok, true, ack.reason);
    return ack.result;
  };
  const old = await boot(first);
  let release;
  const delayed = start(first, new Promise(resolve => { release = resolve; }));
  await Promise.resolve();
  const second = guard.begin();
  release(old);
  assert.equal((await delayed).stale, true);
  assert.equal(discarded, 0);
  for (const bad of [old, { ok: true }, { aborted: true }]) {
    await assert.rejects(start(second, bad), error =>
      error.code === 'LAUNCH_PILOT_MISSING' && describeGameStartFailure(error).text.includes('Try again'));
  }
  assert.equal(discarded, 3);
  assert.deepEqual(entered, []);
  const current = await boot(second);
  const { playerId, playerGeneration, sectorId } = current.publication;
  assert.deepEqual(prepared, [[first.generation, old.publication.playerGeneration], [second.generation, playerGeneration]]);
  assert.equal(playerId, host.state.playerId);
  assert.equal(playerGeneration, host.state.entities.get(playerId).occupantGeneration);
  assert.equal(sectorId, host.state.world.currentSectorId);
  for (const override of [{ playerId: -1 }, { playerGeneration: playerGeneration + 1 }, { sectorId: 'elsewhere' }]) {
    assert.throws(() => requireLaunchPublication(host.state, second,
      { ...current, publication: { ...current.publication, ...override } }), { code: 'LAUNCH_PILOT_MISSING' });
  }
  assert.throws(() => requireLaunchPublication({ ...host.state, entities: new Map() }, second, current));
  assert.equal((await start(second, current)).enteredFlight, true);
  assert.deepEqual(entered, [second.generation]);
  const retry = guard.begin();
  await host.send(0, { kind: 'rpc', id: 'retry', op: 'physicsPrep',
    args: { launchGeneration: retry.generation, playerGeneration } });
  assert.deepEqual(prepared.at(-1), [retry.generation, playerGeneration], 'graphics Retry keeps the prepared pilot');
});
