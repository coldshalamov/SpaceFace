import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { installSimCommandSink } from '../src/core/simLaneSharedCommands.js';
import { createSimCommandRing, pushLaneCommand, applySimCommandEnvelope } from '../src/sim/runtime/simCommandChannel.js';
import { createMarketNews } from '../src/ui/marketNews.js';
import { save } from '../src/save/saveSystem.js';

test('page news reaches the worker save section even when a pin goes away silently', t => {
  const ring = createSimCommandRing();
  t.after(installSimCommandSink(command => pushLaneCommand(ring, command)));
  const bus = createBus();
  const page = { bus, state: { simTime: 600 } };
  const news = createMarketNews(page);
  t.after(() => news.destroy());
  const worker = { state: {}, applyUiFold: () => assert.fail('news changed the modal latch') };
  function capture() {
    for (const command of structuredClone(ring.drain())) applySimCommandEnvelope(command, worker);
    return save._serializeWorldNews.call(worker);
  }
  bus.emit('wreckEcology:seeded', { fieldId: 'reef', seen: true, sectorId: 'home' });
  bus.emit('news:publish', { source: 'chronicler', kind: 'chronicler-legend', text: 'Last tow.' });
  const section = capture();
  assert.equal(section.legendDay, 1);
  assert.equal(section.markers[0].id, 'wreck:reef');
  assert.ok(section.dockLines.length);
  bus.emit('wreckEcology:decayed', { fieldId: 'reef' });
  assert.deepEqual(capture().markers, []);
  assert.equal(section.markers.length, 1);
});
