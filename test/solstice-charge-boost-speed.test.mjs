import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { SOLSTICE } from '../src/data/solstice.js';
import { createSolstice, SOLSTICE_GLOBAL_ANCHOR } from '../src/systems/solstice.js';
import { flightV3 } from '../src/systems/flightV3.js';

test('riding the Solstice beam raises the actual boost limit by 25% for 20 sim seconds', t => {
  const sim = createSimulation({ seed: 24, systems: [createSolstice(), flightV3] });
  t.after(() => sim.dispose());
  const { state, bus, registry } = sim;
  state.mode = 'flight';
  state.run.kind = 'adventure';
  state.world.currentSectorId = SOLSTICE.sectorId;
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const ship = sim.spawn({
    type: 'ship', team: 0, isPlayer: true, radius: 6, mass: 24, hull: 100, hullMax: 100,
    pos: { x: SOLSTICE_GLOBAL_ANCHOR.x + 80, z: SOLSTICE_GLOBAL_ANCHOR.z + 16 },
    data: { defId: 'ship_kestrel' },
    boost: { energy: 100, max: 100, drainRate: 20, topSpeedPct: 0.1 },
  });
  state.playerId = ship.id;
  const dt = 1 / 60;
  const lamp = registry.get('solstice');
  const flight = registry.get(flightV3.name);
  function speedLimit(boost) {
    Object.assign(state.input, { moveZ: 1, boost, assistMode: 'assisted' });
    flight.update(dt, state);
    const { control } = consumePhysicsCommand(ship);
    assert.equal(ship.flags.boosting, boost);
    assert.ok(Number.isFinite(control.maxSpeed) && control.maxSpeed > 0);
    return control.maxSpeed;
  }
  const cruise = speedLimit(false);
  const ordinary = speedLimit(true);
  assert.ok(ordinary > cruise);
  let chargedAt;
  bus.on('solstice:charged', () => { chargedAt = state.simTime; });
  // Hold position near the midpoint of the beam's natural sweep.
  for (let i = 1; i <= 156; i++) {
    state.simTime = i * dt;
    state.tick = i;
    lamp.update(dt);
  }
  assert.ok(chargedAt >= 2.5 && chargedAt <= 2.6);
  assert.equal(ship.flags.lumenChargeUntil, chargedAt + 20);
  assert.equal(speedLimit(false), cruise);
  assert.ok(Math.abs(speedLimit(true) / ordinary - 1.25) < 1e-9);
  // Leave Ceres. The flight owner must respect expiry even without a lantern tick.
  state.world.currentSectorId = 'sector_helios_prime';
  state.simTime = chargedAt + 20 - dt;
  assert.ok(Math.abs(speedLimit(true) / ordinary - 1.25) < 1e-9);
  state.simTime = chargedAt + 20;
  assert.equal(speedLimit(true), ordinary);
});
