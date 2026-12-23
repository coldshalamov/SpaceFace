import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';

function boot(t, extra = {}) {
  const state = createGameState(4242), bus = createBus(), calls = [];
  state.mode = 'flight';
  state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 }),
    arenaId: 'helios_core', wave: 11, phase: 'active', ...extra };
  const owner = Object.create(swarmJuice);
  owner.init({ state, bus });
  t.after(() => owner.destroy());
  bus.on('swarm:announce', (p) => calls.push(p));
  return {
    state, bus, owner, calls,
    counter: (p = {}) => bus.emit('swarm:broodCounter', { kind: 'scrape', familyId: 'leecher', wave: state.run.wave, ...p }),
  };
}

test('a recovery is seen on the ship and its bar: no word crosses the fight', t => {
  const h = boot(t);
  h.state.playerId = 'player-1';
  h.counter();
  h.counter({ kind: 'shell', familyId: 'glassback' });
  h.bus.emit('shieldRestored', { combatantId: 'player-1' });
  h.bus.emit('swarm:supplyCollected', { id: 7, wave: 11, restored: 30, hull: 80, hullMax: 100 });
  h.bus.emit('service:completed', { type: 'repair', restoredHull: 40, restoredArmor: 0 });
  h.bus.emit('swarm:stormDischarge', { bites: 3 });
  assert.equal(h.calls.length, 0);
});

test('cryo weather cues speak their short names on cryo drift only', t => {
  const h = boot(t, { arenaId: 'cryo_drift' });
  h.bus.emit('swarm:cryoWeather', { cue: 'moved', role: 'coolant', wave: 11 });
  assert.equal(h.calls.at(-1).text, 'COLD TANK LOOSE');
  assert.equal(h.calls.at(-1).kind, 'cryo');
  h.bus.emit('swarm:cryoWeather', { cue: 'moved', role: 'heat', wave: 11 });
  assert.equal(h.calls.at(-1).text, 'HEATER LOOSE');
  h.bus.emit('swarm:cryoWeather', { cue: 'spent', role: 'coolant', wave: 11 });
  assert.equal(h.calls.at(-1).text, 'TANK EMPTY');
  h.bus.emit('swarm:cryoWeather', { cue: 'lost', role: 'coolant', wave: 11 });
  assert.equal(h.calls.at(-1).text, 'TANK BROKEN');
  h.bus.emit('swarm:cryoWeather', { cue: 'refilled', role: 'heat', wave: 11 });
  assert.equal(h.calls.at(-1).text, 'HEATER FULL');
  h.bus.emit('swarm:cryoWeather', { cue: 'low', role: 'coolant', wave: 11 });
  assert.equal(h.calls.at(-1).text, 'TANK NEARLY OUT');
  h.bus.emit('swarm:cryoWeather', { cue: 'nonsense', role: 'coolant', wave: 11 });
  h.bus.emit('swarm:cryoWeather', { cue: 'moved', role: 'nonsense', wave: 11 });
  assert.equal(h.calls.length, 6, 'unauthored cues stay silent');
});

test('cryo weather cues stay silent off the cryo room', t => {
  const h = boot(t, { arenaId: 'helios_core' });
  h.bus.emit('swarm:cryoWeather', { cue: 'moved', role: 'coolant', wave: 11 });
  assert.equal(h.calls.length, 0);
});
