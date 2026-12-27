import assert from 'node:assert/strict';
import test from 'node:test';

import { bootSimHost } from '../scripts/test-kit/simHost.mjs';

// The first load parks props in neighbouring sectors. They keep a body and a pose but no velocity, and
// the next save describes them, so the second load is the one that has to cope.
test('a game that was loaded can be saved and loaded again, and again', async () => {
  const h = await bootSimHost({ seed: 47, boot: { kind: 'scenario47a' } });
  await h.reboot({ kind: 'scenario47a' });
  await h.enterFlight({ steps: 0 });
  const errors = [];
  const tags = () => h.state.entityList.filter((e) => e.data?.worldRecordId).map((e) => `${e.id} ${e.data.worldRecordId}`).sort();
  h.bus.on('save:error', (row) => errors.push(row.error || row.reason));
  for (const steps of [30, 90, 30]) {
    await h.step(steps);
    const envelope = JSON.parse(JSON.stringify(h.registry.get('save').serialize('again')));
    const pilot = { ...h.state.entities.get(h.state.playerId).pos };
    const tagged = tags();
    const { ok } = await h.reload(envelope, 'again');
    assert.equal(ok, true, `load refused: ${errors.join('; ')}`);
    const after = h.state.entities.get(h.state.playerId).pos;
    assert.ok(Math.hypot(after.x - pilot.x, after.z - pilot.z) < 0.01, 'the pilot is where they saved');
    // The save may give a record to a body that had none yet; it never swaps or loses one.
    const now = new Set(tags());
    assert.deepEqual(tagged.filter((tag) => !now.has(tag)), [], 'every wreck and actor the world keeps a record of is still that one');
  }
});
