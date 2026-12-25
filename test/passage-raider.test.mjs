import assert from 'node:assert/strict';
import test from 'node:test';
import { BEATS } from '../src/systems/onboarding.js';
import { openingFlight } from './helpers/opening-flight.mjs';

for (const path of ['guns', 'withdraw']) {
  test('the first raider can be left behind by ' + path + ' before the hint closes', t => {
    const { ob, tick, pilot, state, bus } = openingFlight(t);
    const targetId = ob.openingCast.rock; // rescue rail folded into five beats (5c5db013b7)
    bus.emit('tether:latched', { targetId, ownerId: pilot.id });
    bus.emit('massline:throw', { payloadId: targetId });
    tick(6);
    assert.equal(BEATS[ob.currentBeat].key, 'raider');
    const id = ob.raid.ids.raider;
    if (path === 'guns') {
      state.entities.get(id).alive = false;
      bus.emit('entity:killed', { id, killerId: pilot.id });
    } else {
      pilot.pos.x += 1800;
      pilot.vel.x = 300;
      tick();
    }
    assert.ok(Number.isFinite(ob.beatDoneAt.raider));
    assert.equal(ob.raid.ids.raider, id);
    assert.doesNotMatch(ob.beatAction, /rope the raider/i);
    assert.notEqual(state.nav.waypoint?.markerId, 'onboarding:raid');
    tick(6);
    assert.equal(BEATS[ob.currentBeat].key, 'dock');
    assert.match(ob.beatAction, /Helios/i);
  });
}
