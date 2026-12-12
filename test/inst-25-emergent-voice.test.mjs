// INST-25 — an emergent cue reaches its own voice and plays once per event.
// Seed 4242. The muzzle cue is emitted before the system ticks, which is when
// the bus used to be missing. No weapon-fire recipe, no samples.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { allocateEntityId, makeEntity } from '../src/core/entity.js';
import { createGameState } from '../src/core/gameState.js';
import { emergentWeaponByKind } from '../src/data/emergentPrimitives.js';
import { audio, AUDIO_RECIPE_BY_ID } from '../src/audio/audioSystem.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { emergentPrimitives, launchEmergent } from '../src/systems/emergentPrimitives.js';

function ship(state, x) {
  const entity = makeEntity({
    type: 'ship',
    alive: true,
    pos: { x, z: 0 },
    radius: 4,
    hull: 100,
    hullMax: 100,
  });
  entity.id = allocateEntityId(state);
  state.entities.set(entity.id, entity);
  state.entityList.push(entity);
  return entity;
}

function boot() {
  const bus = createBus();
  const heard = [];
  const deck = createBus();
  bus.on('emergent:audio', cue => {
    const receipt = projectBridgeEvent('emergent:audio', cue);
    assert.equal(receipt.dropped, false);
    heard.push(receipt.flat);
    deck.emit('emergent:audio', receipt.flat);
  });
  const state = createGameState(4242);
  state.mode = 'flight';
  state.input.actions = {};
  const player = ship(state, 0);
  state.playerId = player.id;
  emergentPrimitives.init({ state, bus, helpers: {}, registry: null });
  const shooter = ship(state, 200);
  const calls = [];
  const mixer = Object.create(audio);
  mixer.play = (id, opts) => { calls.push({ id, ...opts }); };
  mixer.init({ bus: deck, state, helpers: {} });
  return { deck, heard, state, shooter, mixer, calls };
}

test('live reaction cues cross to the presentation mixer once and keep the contact position', () => {
  const { deck, heard, state, shooter, mixer, calls } = boot();
  try {
    assert.equal(launchEmergent(state, shooter, emergentWeaponByKind('sticky'), 0), true);
    assert.equal(launchEmergent(state, shooter, emergentWeaponByKind('primer'), 0), true);
    assert.deepEqual(calls.map(c => c.id), ['sfx_emergent_slug', 'sfx_emergent_crackle']);
    assert.equal(heard.length, 2);
    for (const [i, cue] of heard.entries()) {
      assert.equal(AUDIO_RECIPE_BY_ID[cue.id].id, cue.id);
      assert.deepEqual(calls[i].position, { x: cue.x, z: cue.z });
      assert.equal(calls[i].gain, 0.8);
    }
    assert.equal(calls[0].pan, 0.5);
    assert.equal(heard[0].impulse, 30);
    deck.emit('emergent:audio', { id: 'sfx_wpn_pulse_laser' });
    deck.emit('emergent:audio', { id: 'sfx_emergent_unknown' });
    assert.equal(calls.length, 2);
    mixer.init({ bus: deck, state, helpers: {} });
    deck.emit('emergent:audio', heard[0]);
    assert.equal(calls.length, 3, 'one subscription after init');
  } finally {
    mixer.destroy();
    emergentPrimitives.destroy();
  }
  deck.emit('emergent:audio', heard[0]);
  assert.equal(calls.length, 3, 'no reaction voice after shutdown');
});
