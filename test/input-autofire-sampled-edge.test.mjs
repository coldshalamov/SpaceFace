// gate9-autofire-key: the Settings "Auto-fire" row is rebindable in data, but a key bound to
// `autoFire` must also reach the sim tick. The press rides the sampled-edge queue (the same path
// the context-wheel tap uses) and the update drains it into actions.autoTargetToggle, which
// autoTargetAssist consumes. One physical press is one toggle: holding the key and a browser
// key-repeat packet must not fire it again.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { input, applyFlightKeyEvent } from '../src/systems/input.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';

function boot() {
  const sim = createSimulation({ seed: 5172026, bus: createBus(), systems: [input] });
  const { state } = sim;
  state.mode = 'flight';
  state.settings.gameplay.controlScheme = 'pilot';
  state.settings.controls.bindings = { autoFire: ['KeyY'] };
  const player = sim.spawn({
    ...makeShipEntitySpec('ship_kestrel', { pos: { x: 0, z: 0 }, rot: 0 }),
    isPlayer: true,
  });
  state.playerId = player.id;
  state.world = { ...(state.world || {}), currentSectorId: 'sector_a' };
  return { sim, state, host: sim.registry.get('input') };
}

test('a key bound to Auto-fire produces exactly one sampled toggle per physical press', () => {
  const { sim, state, host } = boot();
  const key = (pressed, extra = {}) => applyFlightKeyEvent(host, { code: 'KeyY', pressed, ...extra });

  key(true);
  sim.step();
  assert.equal(state.input.actions.autoTargetToggle, true,
    'the rebound key queues the same edge the wheel tap does');

  sim.step();
  assert.equal(state.input.actions.autoTargetToggle, false,
    'a key still held is one press, not a level that retriggers every tick');

  key(false);
  sim.step();
  assert.equal(state.input.actions.autoTargetToggle, false, 'key-up toggles nothing');

  key(true);
  sim.step();
  assert.equal(state.input.actions.autoTargetToggle, true,
    'a fresh press after the release toggles again');

  key(true, { repeat: true });
  sim.step();
  assert.equal(state.input.actions.autoTargetToggle, false,
    'a held key repeat is not a second press');
  sim.step();
  assert.equal(state.input.actions.autoTargetToggle, false,
    'the repeat never left a buffered press behind');
});
