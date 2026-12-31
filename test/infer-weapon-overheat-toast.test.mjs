// Wave B (fh2-refvid-01) supersedes the player half of this test: player guns carry no
// heat, never vent and post no overheat toast. The vent law itself survives for NPC banks
// (lockout via _lockUntil, and one `weapons:vent` start naming the ship, which the plume, the
// glowing fins and the sagging railgun listen for). It never posts a toast.
import test from 'node:test';
import assert from 'node:assert/strict';
import { railgunSpoolSags } from '../src/audio/minimalActionAudio.js';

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

test('an NPC cooked bank vents once (lockout, one receipt in its own name); a cooked player gun simply fires', () => {
  const { sys, state, player, events } = host();
  player.data = {};
  state.simTime = 1;
  const w = { defId: 'test', _heat: 100, heatMax: 100, heat: 8, energyCost: 1, _cooldown: 0 };
  const def = { heatPerShot: 8, heatMax: 100, energyCost: 1 };
  sys.state = state;
  sys._byId = new Map([[w.defId, def]]);

  // Player: never vents, never locks, fires through the stale heat stamp at no cost.
  assert.equal(sys._beginVent(player, state, w), false, 'player guns never vent (Wave B)');
  let fired = 0;
  sys._emitProjectileVolley = () => { fired += 1; };
  assert.equal(sys._serviceProjectileWeapon(player, w, def, true, 50, 1 / 60, state, 0, null), 50);
  assert.equal(fired, 1, 'the cooked player gun fires — heat is deleted for the player');
  assert.deepEqual(events.filter((e) => e.name === 'toast' || e.name === 'weapons:vent'), [],
    'no vent receipt and no overheat toast on the player path');

  // NPC bank: the same cooked mount vents ship-wide exactly once and then holds fire.
  const npc = { id: 2, pos: { x: 0, z: 0 }, rot: 0, data: { weapons: [w] } };
  w._heat = 100; w._cooldown = 0; w._lockUntil = 0;
  assert.equal(sys._beginVent(npc, state, w), true);
  assert.equal(sys._beginVent(npc, state, w), false, 'a second vent call while locked is a no-op');
  assert.ok(w._lockUntil > state.simTime, 'the NPC vent locks the mount');
  assert.equal(sys._serviceProjectileWeapon(npc, w, def, false, 50, 1 / 60, state, 0, null), 50);
  assert.equal(fired, 1, 'NPC fire holds during the vent');
  assert.deepEqual(events.filter((e) => e.name === 'toast' || e.name === 'weapons:vent'),
    [{ name: 'weapons:vent', payload: { phase: 'start', ownerId: 2, weaponId: w.defId, until: w._lockUntil } }],
    'the vent is announced once, for the ship that vents, with no toast');
  // The charging railgun's whine only sags for the gun it belongs to, so the vent has to name the gun.
  const vent = events.find((e) => e.name === 'weapons:vent').payload;
  assert.equal(railgunSpoolSags(vent, 2, w.defId), true);
});
