import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { createSimTestHost } from '../src/testing/simTestHost.js';

const dom = (d) => ({ kind: 'domEvent', d });
const down = (state, code, repeat = false) => dom(flightKeyDownDescriptor(state, { code, repeat }));
const up = (code) => dom(flightKeyUpDescriptor({ code }));

async function restore(host, slot, version) {
  const bytes = readFileSync(new URL(`./fixtures/saves/continue-v${version}-free.json`, import.meta.url), 'utf8');
  const committed = new Promise((resolve, reject) => {
    const remove = () => { offCommit(); offError(); };
    const offCommit = host.bus.on('save:restoreCommitted', (p) => { remove(); resolve(p.slot); });
    const offError = host.bus.on('save:error', (p) => { remove(); reject(new Error(JSON.stringify(p))); });
  });
  await host.send(0, { kind: 'mode', mode: 'loading' },
    { kind: 'busEmit', emit: 'game:load', payload: { slot, __laneStorage: { [`sf.save.${slot}`]: bytes } } });
  assert.equal(await committed, slot);
  assert.equal(await host.registry.get('physics').prepareBackend(host.state), true);
}

test('Continue twice and F9 discard outgoing commands, then held and fresh W fly the restored ship', async () => {
  const host = await createSimTestHost({ seed: 4242, boot: null });
  const s = host.state;
  const flight = { kind: 'mode', mode: 'flight' };
  try {
    for (const [label, slot, version] of [
      ['Continue', 'auto', 32], ['second Continue', 'auto', 32], ['F9', 'quick', 15],
    ]) {
      await restore(host, slot, version);
      const p = s.entities.get(s.playerId);
      const { x, z } = p.pos;
      const forward = () => p.vel.x * Math.cos(p.rot) + p.vel.z * Math.sin(p.rot);
      const before = forward();
      if (slot === 'quick') {
        await host.step(1, flight);
        assert.equal(s.input.moveZ, 0, 'the old W cannot fly the quick-save');
        await host.step(1, down(s, 'KeyW'));
      } else {
        // A movement key held through the reveal is live even when the OS sends a repeat.
        await host.send(0, down(s, 'KeyW', label === 'second Continue'));
        await host.step(1, flight);
      }
      assert.equal(s.input.moveZ, 1, label);
      assert.equal(s.input.turnIntent, 0, 'the old turn was released');
      assert.deepEqual(s.input.selectEdges, [], 'no Tab press crosses worlds');
      await host.step(24);
      assert.ok(forward() > before + 15, `${label}: W accelerates along the nose`);
      assert.ok(Math.hypot(p.pos.x - x, p.pos.z - z) > 4, `${label}: the hull moved`);
      await host.step(1, up('KeyW'));
      assert.equal(s.input.moveZ, 0);
      // Simulate the last controls arriving between ticks just before the next load.
      await host.send(0, down(s, 'KeyW'), down(s, 'KeyA'), down(s, 'Tab'));
    }
  } finally { host.dispose(); }
});
