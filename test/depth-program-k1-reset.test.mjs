import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimTestHost } from '../src/testing/simTestHost.js';

async function bootNewGame(host, seed, id) {
  const reply = await host.send(0, { kind: 'mode', mode: 'loading' },
    { kind: 'rpc', id, op: 'newGameBoot', args: { opts: { seed } } });
  const ack = reply.rpcAcks?.find(row => row.id === id);
  assert.ok(ack?.ok && ack.result?.ok, 'new-game boot refused: ' + JSON.stringify(ack)?.slice(0, 300));
  await host.send(0, { kind: 'mode', mode: 'flight' });
}

test('a fresh New Game boot invokes K1 state owners exactly once through the real reset pass', async () => {
  const host = await createSimTestHost({ seed: 47 });
  try {
    const calls = [];
    for (const id of ['world', 'lossLedger', 'factionPresence']) {
      const system = host.registry.get(id);
      assert.ok(system && typeof system.newGame === 'function', id + ' owns a fresh-run reset');
      const original = system.newGame.bind(system);
      system.newGame = (...args) => { calls.push(id); return original(...args); };
    }
    await bootNewGame(host, 47, 'depth-program-k1-new-game');
    assert.equal(calls.filter((name) => name === 'lossLedger').length, 1);
    assert.equal(calls.filter((name) => name === 'factionPresence').length, 1);
    assert.ok(calls.indexOf('lossLedger') < calls.indexOf('factionPresence'));
  } finally { host.dispose(); }
});
