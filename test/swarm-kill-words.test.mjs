// Kill words, screens half: `swarm:word` is the one surface. One word at a time; a second word
// inside 1.2 s is dropped unless it is a hero replacing a multi. Headless fake document + bus.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { swarmJuiceHud } from '../src/ui/swarmJuiceHud.js';

function mount() {
  const bus = createBus();
  const state = { simTime: 10 };
  swarmJuiceHud.init({ state, bus, helpers: {} });
  // The layer may not mount headless; stand a minimal pool in so the surface logic runs.
  if (!swarmJuiceHud._dom) swarmJuiceHud._dom = {};
  swarmJuiceHud._popupPool = Array.from({ length: 6 }, () => ({ hidden: true, dataset: {}, style: {} }));
  return { bus, state };
}
const live = () => swarmJuiceHud._popups.map((r) => r.node.textContent);
const word = (bus, o) => bus.emit('swarm:word', { pos: { x: 1, z: 2 }, score: 0, credits: 0, ...o });

test('one multi shows one stencilled word with its multiplier', () => {
  const { bus } = mount();
  word(bus, { word: 'DOUBLE', kind: 'multi', mult: 2.5 });
  assert.deepEqual(live(), ['DOUBLE x2.5']);
  assert.equal(swarmJuiceHud._popups[0].node.dataset.kind, 'multi');
  swarmJuiceHud.destroy();
});

test('two multis inside 1.2 s show one word; a later one shows again', () => {
  const { bus, state } = mount();
  word(bus, { word: 'DOUBLE', kind: 'multi' });
  state.simTime += 0.5;
  word(bus, { word: 'TRIPLE', kind: 'multi' });
  assert.deepEqual(live(), ['DOUBLE']);
  state.simTime += 0.8;
  word(bus, { word: 'TRIPLE', kind: 'multi' });
  assert.deepEqual(live(), ['DOUBLE', 'TRIPLE']);
  swarmJuiceHud.destroy();
});

test('a hero replaces a multi inside the window; a multi never replaces a hero', () => {
  const { bus, state } = mount();
  word(bus, { word: 'DOUBLE', kind: 'multi' });
  state.simTime += 0.3;
  word(bus, { word: 'CRUSHED', kind: 'hero' });
  assert.deepEqual(live(), ['CRUSHED']);
  state.simTime += 0.3;
  word(bus, { word: 'TRIPLE', kind: 'multi' });
  assert.deepEqual(live(), ['CRUSHED']);
  swarmJuiceHud.destroy();
});

test('per-kill popups paint nothing', () => {
  const { bus } = mount();
  bus.emit('swarm:killPopup', { pos: { x: 0, z: 0 }, word: 'PUNCHED', score: 100 });
  assert.deepEqual(live(), []);
  swarmJuiceHud.destroy();
});
