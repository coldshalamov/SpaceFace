import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { campaignHost } from './helpers/campaignStore.mjs';

const dom = (d) => ({ kind: 'domEvent', d });
const down = (state, code, repeat = false) => dom(flightKeyDownDescriptor(state, { code, repeat }));
const up = (code) => dom(flightKeyUpDescriptor({ code }));

async function restore(host, seed, slot, version, generation = 1) {
  const bytes = readFileSync(new URL(`./fixtures/saves/continue-v${version}-free.json`, import.meta.url), 'utf8');
  const envelope = JSON.parse(bytes);
  // SAVE-S2 retired the flat __laneStorage staging: Continue reads the campaign
  // file store over the save port, so seed the envelope there and load its
  // qualified slot the way the title screen does (game:load, loadSlotIntent).
  await seed('copy', slot, envelope, generation);
  const qualified = `copy:${slot}`;
  const loaded = [];
  const committed = [];
  const offLoaded = host.bus.on('save:loaded', (p) => loaded.push(p && p.slot));
  const offCommitted = host.bus.on('save:restoreCommitted', (p) => committed.push(p && p.slot));
  const offError = host.bus.on('save:error', (p) => loaded.push('error:' + JSON.stringify(p)));
  try {
    await host.send(0, { kind: 'mode', mode: 'loading' },
      { kind: 'busEmit', emit: 'game:load', payload: { slot: qualified, savedAt: envelope.savedAt } });
    // Generous waits: the load, the restore and the physics prep run on wall time, and a busy
    // machine slows all three.
    for (let i = 0; i < 6000 && !loaded.length; i++) { await host.send(0); await new Promise((r) => setTimeout(r, 5)); }
    assert.deepEqual(loaded, [qualified], 'Continue loads the save');
    // The worker publishes save:loaded while the paced physics restore is still running; main
    // waits for save:restoreCommitted before it sends physicsPrep, and waiting on the same
    // event keeps the restore lease from refusing preparation.
    for (let i = 0; i < 6000 && !committed.length; i++) { await host.send(0); await new Promise((r) => setTimeout(r, 5)); }
    assert.deepEqual(committed, [qualified], 'the restore commits before physics preparation');
  } finally { offLoaded(); offCommitted(); offError(); }
  // finalizeLoadedGame on main: physics.prepareBackend -> lane facade -> rpc physicsPrep.
  let reply = await host.send(0, { kind: 'rpc', id: 'continue-prep', op: 'physicsPrep', args: { backend: 'rapier-dynamic' } });
  for (let i = 0; i < 3000 && !((reply && reply.rpcAcks) || []).some((a) => a.id === 'continue-prep'); i++) {
    await new Promise((r) => setTimeout(r, 10));
    reply = await host.send(0);
  }
  assert.equal(host.state.physicsRuntime?.diagnostics?.sg02Ready, true, 'the physics world is live after Continue');
}

test('Continue twice and F9 keep the keys still under the hand, drop the ones let go, and lose no Tab across worlds', async (t) => {
  const { h: host, seed } = await campaignHost(t, { seed: 4242, boot: null });
  const s = host.state;
  const flight = { kind: 'mode', mode: 'flight' };
  try {
    // The F9 leg is the oldest supported save version: v15 is below the supported
    // window (floor 26) and is refused as older_version by design.
    for (const [label, slot, version, generation] of [
      ['Continue', 'auto', 32, 1], ['second Continue', 'auto', 32, 2], ['F9', 'quick', 26, 1],
    ]) {
      await restore(host, seed, slot, version, generation);
      const p = s.entities.get(s.playerId);
      const { x, z } = p.pos;
      const forward = () => p.vel.x * Math.cos(p.rot) + p.vel.z * Math.sin(p.rot);
      const before = forward();
      // The turn is let go while the loading screen is up; W stays under the finger.
      await host.send(0, up('KeyA'));
      if (slot === 'quick') {
        await host.step(1, flight);
        assert.equal(s.input.moveZ, 1, 'W never left the hand, so it flies the quick-save');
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
