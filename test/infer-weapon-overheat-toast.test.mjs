// Vent events own the overheat warning for a cooked gun.
import test from 'node:test';
import assert from 'node:assert/strict';

import { weapons } from '../src/systems/weapons.js';

function host() {
  const events = [];
  const sys = Object.assign(Object.create(weapons), {
    bus: { emit(name, payload) { events.push({ name, payload }); } },
  });
  const state = { playerId: 1, settings: { gameplay: {} } };
  const player = { id: 1, pos: { x: 0, z: 0 }, rot: 0 };
  return { sys, state, player, events };
}

test('holding fire on a cooked gun emits one vent and no duplicate overheat toast', () => {
  const { sys, state, player, events } = host();
  player.data = {};
  state.simTime = 1;
  const w = { defId: 'test', _heat: 100, heatMax: 100, heat: 8, energyCost: 1, _cooldown: 0 };
  const def = { heatPerShot: 8, heatMax: 100, energyCost: 1 };
  sys.state = state;
  sys._byId = new Map([[w.defId, def]]);
  assert.equal(sys._beginVent(player, state, w), true);
  assert.equal(sys._beginVent(player, state, w), false);
  for (let i = 0; i < 2; i++) {
    assert.equal(sys._serviceProjectileWeapon(player, w, def, true, 50, 1 / 60, state, 0, null), 50);
  }
  assert.deepEqual(events.map(({ name, payload }) => [name, payload.phase]), [['weapons:vent', 'start']]);
});
