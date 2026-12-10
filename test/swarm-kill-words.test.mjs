import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { swarmJuiceHud } from '../src/ui/swarmJuiceHud.js';

function mount(t) {
  const bus = createBus();
  const state = { simTime: 10 };
  const hud = Object.create(swarmJuiceHud);
  const helpers = { worldToScreen: () => ({ x: 450, y: 360, onScreen: true }) };
  hud.init({ state, bus, helpers });
  hud._popupPool = Array.from({ length: 6 }, () => ({ hidden: true, dataset: {}, style: {} }));
  t.after(() => hud.destroy());
  function emit(event, payload, atS) {
    bus.emit(event, { pos: { x: 1, z: 2 }, ...payload, atS });
    hud._paintImpactPopups(atS, false);
  }
  return { emit, visible: () => hud._popups.map((p) => p.node.textContent) };
}

test('a hero replaces a multi word and keeps the score popup on the body', (t) => {
  const { emit, visible } = mount(t);
  emit('swarm:killPopup', { score: 120, word: 'PUNCHED' }, 10);
  emit('swarm:word', { kind: 'multi', word: 'TRIPLE' }, 10.02);
  assert.deepEqual(visible(), ['+120', 'TRIPLE']);
  emit('swarm:word', { kind: 'hero', word: 'CRUSHED', mult: 2.5 }, 10.3);
  assert.deepEqual(visible(), ['+120', 'CRUSHED x2.5']);
  emit('swarm:word', { kind: 'multi', word: 'QUAD' }, 10.5);
  assert.deepEqual(visible(), ['+120', 'CRUSHED x2.5']);
});
