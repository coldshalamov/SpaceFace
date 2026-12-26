// The last three hostiles are committed to the hunt and named on swarm:lastThree so their
// off-screen arrows can say so. The arrows used to pulse only for the slower swarm:hunt order.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createThreatHalo } from '../src/ui/threatHalo.js';
import { mockDocument } from './helpers/threatDocument.mjs';

test('the named off-screen arrows pulse when the last three start in', () => {
  const mock = mockDocument();
  const oldDoc = globalThis.document;
  globalThis.document = mock.document;
  try {
    const bus = createBus();
    const halo = createThreatHalo(mock.document.createElement('div'), bus);
    const player = { id: 'p', type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
    const enemy = { id: 7, type: 'ship', team: 1, alive: true, pos: { x: 900, z: 0 }, vel: { x: 0, z: 0 },
      data: { encounter: true, ai: {} } };
    const state = { tick: 0, simTime: 0, playerId: 'p', entityList: [player, enemy] };
    const project = (world, out) => {
      out.x = 640 + world.x;
      out.y = 360;
      out.onScreen = false;
      return out;
    };
    const arrow = () => {
      halo.update(player, state, project);
      state.tick += 1;
      state.simTime = state.tick / 60;
      return halo.records.hostiles.filter((r) => r.show);
    };
    assert.equal(arrow().length, 1);
    assert.equal(arrow()[0].huntAt || 0, 0);
    bus.emit('swarm:lastThree', { wave: 3, ids: [7], at: [{ x: 900, z: 0 }], tick: state.tick });
    assert.ok(arrow()[0].huntAt > 0, 'the arrow restarts its pulse');
    halo.destroy();
    assert.doesNotThrow(() => bus.emit('swarm:lastThree', { ids: [7] }));
  } finally {
    globalThis.document = oldDoc;
  }
});
