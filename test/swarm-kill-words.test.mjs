// Kill words, screens half: `swarm:word` is the one surface. One word at a time; a second word
// inside 1.2 s is dropped unless it is a hero replacing a multi. Headless fake document + bus.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { combat } from '../src/systems/combat.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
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

function bootSim(t) {
  const state = createGameState(4);
  state.mode = 'flight';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 });
  Object.assign(state.run, { phase: 'active', wave: 1 });
  const player = { id: state.nextEntityId++, type: 'ship', alive: true, team: 0 };
  state.playerId = player.id;
  state.entities.set(player.id, player);
  const bus = createBus();
  const ctx = { state, bus, helpers: {} };
  const combatSystem = Object.create(combat);
  const juiceSystem = Object.create(swarmJuice);
  combatSystem.init(ctx);
  juiceSystem.init(ctx);
  t.after(() => juiceSystem.destroy());

  const words = [];
  bus.on('swarm:word', (p) => words.push({ tick: state.tick, ...p }));
  function kill(tick, mass = 16, lethal = { origin: { kind: 'weapon' } }) {
    state.tick = tick;
    state.simTime = tick / 60;
    const id = state.nextEntityId++;
    const victim = {
      id, type: 'ship', alive: true, team: 1, mass, pos: { x: id, z: -4 },
      data: { runCohort: 'survival', stuntThreat: { baseScore: 120, credits: 4 } },
    };
    state.entities.set(id, victim);
    combatSystem.kill(victim, player.id, lethal);
    assert.equal(victim.alive, false);
    return victim.pos;
  }
  return { kill, words };
}

test('ordinary Swarm kills mark DOUBLE and TRIPLE inside the kill window', (t) => {
  const { kill, words } = bootSim(t);
  kill(60);
  assert.deepEqual(words, []);
  const doublePos = kill(75);
  const triplePos = kill(90);
  kill(130);
  assert.deepEqual(words, [
    { tick: 75, pos: doublePos, word: 'DOUBLE', score: 120, credits: 4, mult: null, kind: 'multi' },
    { tick: 90, pos: triplePos, word: 'TRIPLE', score: 120, credits: 4, mult: null, kind: 'multi' },
  ]);
});

test('a capital death marks one hero even when the same kill qualifies as a multi', (t) => {
  const { kill, words } = bootSim(t);
  kill(60);
  const pos = kill(75, 240);
  kill(75, 240);
  assert.deepEqual(words.map((w) => [w.tick, w.pos, w.kind]), [[75, pos, 'hero']]);
});

test('a collision receipt credits a thrown heavy kill as a hero', (t) => {
  const { kill, words } = bootSim(t);
  const lethal = {
    origin: { kind: 'collision' },
    packet: {
      source: {
        kind: 'collision_craft',
        collisionPresentation: {
          surface: 'craft',
          provenance: { tag: 'massline_throw', appliedTick: 57 },
        },
      },
    },
  };
  kill(60, 55, lethal);
  assert.deepEqual(words, []);
  const pos = kill(120, 110, lethal);
  assert.deepEqual(words.map((w) => [w.tick, w.pos, w.kind, w.mult]), [[120, pos, 'hero', 2.5]]);
});
