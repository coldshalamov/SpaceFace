import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { world } from '../src/systems/world.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { seatOpeningPilot } from '../src/core/newGameBoot.js';
import { onboarding } from '../src/systems/onboarding.js';

test('a straight departure clears the Helios ring and the first throw points away from traffic', t => {
  const sim = createAuthoritativeRuntime({ seed: 73311, systems: [world] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'loading';
  const pilot = sim.spawn(makeShipEntitySpec('ship_hawser', { isPlayer: true, player: state.player }));
  state.playerId = pilot.id;
  const owner = sim.getSystem('world');
  owner.enterSector('sector_helios_prime');
  assert.ok(seatOpeningPilot(state, owner, pilot));
  const station = state.entityList.find(e => e.type === 'station' && e.data?.stationId === 'station_helios');
  const sideways = pos => Math.cos(pilot.rot) * (pos.z - pilot.pos.z) - Math.sin(pilot.rot) * (pos.x - pilot.pos.x);
  assert.ok(Math.abs(sideways(station.pos)) > station.data.dockRadius + pilot.radius);
  assert.equal(Math.hypot(pilot.vel.x, pilot.vel.z), 0);
  for (const draw of [0.01, 0.49, 0.51, 0.99]) {
    const lesson = Object.assign(Object.create(onboarding), {
      state: { playerId: pilot.id, entities: state.entities, entityList: state.entityList, rng: () => draw },
      helpers: { spawnEntity: spec => sim.spawn(spec) },
    });
    const { rock, derelict } = lesson._createRescueCast({ active: true, ids: {} });
    for (const body of [rock, derelict]) {
      assert.ok(sideways(body.pos) * sideways(station.pos) < 0);
      assert.ok(Math.abs(sideways(body.pos)) > body.radius + pilot.radius);
    }
    assert.ok(Math.abs(Math.hypot(rock.pos.x - pilot.pos.x, rock.pos.z - pilot.pos.z) - 75) < 0.01);
  }
});
