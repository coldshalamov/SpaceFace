// PLAY-BERTH-OFFER-WAITS: for three seconds after the Rope lets go, the berth offer stays quiet
// so the player watches the throw. A station the pilot targeted keeps its prompt, and a state
// that never held the Rope behaves as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveBerthOffer } from '../src/ui/flightHelm.js';

function world({ targetId = null, ropeHeld = false } = {}) {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 } };
  const station = { id: 10, type: 'station', alive: true, name: 'Station 10', pos: { x: 3000, z: 0 }, data: {} };
  const entities = new Map([[1, player], [10, station]]);
  return {
    mode: 'flight', playerId: 1, simTime: 10, tick: 600,
    entities, entityList: [...entities.values()],
    player: { targetId, tether: { active: ropeHeld } },
    nav: { autopilot: null, waypoint: null },
    ui: {},
  };
}

test('the berth offer is there while the Rope is held, quiet for three seconds after it lets go, then back', () => {
  const state = world({ ropeHeld: true });
  assert.ok(resolveBerthOffer(state), 'on the Rope at 10 s the offer is there');
  state.player.tether.active = false;
  state.simTime = 10.1;
  assert.equal(resolveBerthOffer(state), null, 'just let go: quiet');
  state.simTime = 12.9;
  assert.equal(resolveBerthOffer(state), null, 'still inside three seconds: quiet');
  state.simTime = 13.1;
  assert.ok(resolveBerthOffer(state), 'three seconds past the throw: the offer is back');
});

test('a station the pilot targeted keeps its prompt through the quiet', () => {
  const state = world({ targetId: 10, ropeHeld: true });
  assert.ok(resolveBerthOffer(state));
  state.player.tether.active = false;
  state.simTime = 10.1;
  const offer = resolveBerthOffer(state);
  assert.ok(offer, 'chosen station: never quiet');
  assert.equal(offer.chosen, true);
  state.simTime = 12.9;
  assert.ok(resolveBerthOffer(state), 'still offered at 12.9 s');
});

test('a state that never had the Rope on it is offered the berth at once, as before', () => {
  const state = world();
  assert.ok(resolveBerthOffer(state));
  state.simTime = 10.1;
  assert.ok(resolveBerthOffer(state));
});
