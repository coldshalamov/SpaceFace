import test from 'node:test';
import assert from 'node:assert/strict';
import { bootHeadlessGame, BotInputBridge } from '../src/testing/bots/harness.js';

test('headless production boot accepts lane keyboard, mouse, and world-cursor input', async () => {
  const rt = await bootHeadlessGame({ seed: 73311, swarm: true });
  try {
    const bridge = new BotInputBridge(rt);
    bridge.apply({ keys: new Set(['KeyW']), aim: { x: 100, z: 0 }, fire: true });
    for (let i = 0; i < 6; i += 1) {
      rt.step(1 / 60);
      bridge.drainActionReceipts();
    }
    assert.equal(rt.state.input.moveZ, 1);
    assert.equal(rt.state.input.fire, true);
    assert.equal(Math.round(rt.state.input.aimWorld.x), 100);
    assert.equal(rt.state.mode, 'flight');
    assert.equal(rt.state.run.kind, 'survival');
    bridge.releaseAll();
  } finally {
    rt.dispose();
  }
});
