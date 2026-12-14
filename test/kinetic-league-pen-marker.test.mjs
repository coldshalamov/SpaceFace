// Row 9 — the contain pen is scored at a moving centre (regionCenter: ±4 wu sideways,
// ±2.5 wu deep on the slip arena). The drawn beacon used to stay at the authored spot, so
// pucks near the rim could score on one side of the mark and miss on the other. The venue
// owns the beacon; every tick it is posed on the same centre the rules use.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootRealPath } from '../scripts/lib/bench/realPath.mjs';
import { orbitalGallery } from '../src/gallery/orbital/system.js';
import { createKineticLeague } from '../src/sports/kineticLeague/system.js';
import { fields } from '../src/systems/fields.js';
import { regionCenter } from '../src/sports/kineticLeague/session.js';

async function host() {
  const run = await bootRealPath({ seed: 4242,
    systems: [orbitalGallery, createKineticLeague(), fields, 'flightV3', 'actions', 'physics'],
    hulls: [{ hullId: 'ship_kestrel', pos: { x: 0, z: 0 }, rot: 0, isPlayer: true }] });
  run.state.mode = 'flight';
  return run;
}

test('the contain pen beacon sits on the scored pen every tick', async () => {
  const run = await host();
  try {
    const league = run.runtime.getSystem('kineticLeague');
    const session = league.beginMatch('kl-12', { practice: true });
    assert.equal(session.ok, true, session.reason);
    assert.equal(session.event.sport, 'contain');
    const venue = league._venue;
    assert.ok(venue?.ok, 'the contain court mounted');

    const beacon = venue.entity('goal:pen');
    assert.ok(beacon, 'the pen beacon exists');
    assert.equal(beacon.physicsBody, false, 'a moving beacon is posed by the venue, not physics');

    // Before the first scored tick the beacon still sits on the authored spot; the scored
    // centre is already offset (cos 0 * 2.5 deep), which is the drift the player saw.
    assert.deepEqual({ x: beacon.pos.x - venue.center.x, z: beacon.pos.z - venue.center.z },
      { x: 0, z: -16 });

    for (let tick = 1; tick <= 150; tick += 1) {
      run.step(1);
      const pen = regionCenter(session);
      assert.ok(Math.abs((beacon.pos.x - venue.center.x) - pen.x) < 1e-9,
        `tick ${tick}: beacon x follows the scored pen`);
      assert.ok(Math.abs((beacon.pos.z - venue.center.z) - pen.z) < 1e-9,
        `tick ${tick}: beacon z follows the scored pen`);
    }

    // The pen actually swung: the mark is not the authored spot any more.
    const pen = regionCenter(session);
    assert.ok(Math.abs(pen.x) > 1e-6 && Math.abs(pen.z + 16) > 1e-6, 'the pen moved off its authored spot');
    assert.ok(venue.owned.has(beacon.id), 'the venue still owns the beacon');
    assert.equal(run.state.entities.get(beacon.id), beacon, 'the beacon stays the one spawned entity');

    league.leave();
  } finally { run.dispose(); }
});
