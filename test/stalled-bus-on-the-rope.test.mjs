// Late Benny's stalled bus stands off the 47-A road. The Rope reaches past the edge of the screen,
// and physics keeps no body for an idle ship out there, so F chose the bus and then could not hold it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignHost } from './helpers/campaignStore.mjs';
import { STRANGE_SPOT_BY_ID } from '../src/data/strangeCargo.js';
import { captureDisplayedLineIdentity } from '../src/core/inputCapture.js';

test("F with no pointer picks Late Benny's bus off the edge of the screen, and the Rope holds it", async (t) => {
  const dom = (d) => ({ kind: 'domEvent', d });
  const { h: host } = await campaignHost(t, { seed: 4242 });
  const s = host.state;
  const ship = s.entities.get(s.playerId);
  const spot = STRANGE_SPOT_BY_ID.get('strange_helios_road');
  Object.assign(s.onboarding, { active: false, finished: true }); // the first lesson keeps F for its own rock
  Object.assign(ship.pos, { x: spot.pos.x + 80, z: spot.pos.z });
  Object.assign(ship.vel, { x: 0, z: 0 });
  host.registry.get('physics').seatRelocatedPlayerBody();
  await host.step(30);
  const bus = s.entityList.find((e) => e.alive !== false && e.data?.jobBus);
  assert.ok(bus, 'the bus is out there');
  assert.ok(Math.hypot(bus.pos.x - ship.pos.x, bus.pos.z - ship.pos.z) > 350, 'well off the screen');
  const denied = [];
  host.bus.on('tether:latchDenied', (p) => denied.push(p.reason));
  await host.step(1, dom({ type: 'keydown', code: 'KeyF', pressed: true, repeat: false, shiftKey: false, blocked: false,
    tetherAttachment: captureDisplayedLineIdentity(s) }));
  await host.step(1, dom({ type: 'keyup', code: 'KeyF', pressed: false }));
  await host.step(20);
  assert.deepEqual(denied, []);
  assert.equal(s.player.tether.active && s.player.tether.targetId, bus.id, 'the bus is on the Line');
});
