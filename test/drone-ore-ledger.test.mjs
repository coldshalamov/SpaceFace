// Drones take ore out of the same belt as the beam: what they cut stays cut, and a rock they finish
// leaves its spent core and stays finished when the pilot comes back.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { automation } from '../src/systems/automation.js';
import { fieldDepletion, fieldMemoryReadout } from '../src/systems/fieldDepletion.js';
import { mining } from '../src/systems/mining.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { world } from '../src/systems/world.js';
import { promoteAsteroidFieldRock } from '../src/world/asteroidField.js';

const HELIOS = 'sector_helios_prime';
const CERES = 'sector_ceres_belt';
const FIELD = 'f_helios_starter';

function boot() {
  const sim = createSimulation({ seed: 4242, systems: [spawnBudget, mining, fieldDepletion, automation, world] });
  const { state } = sim;
  state.mode = 'flight';
  state.playerId = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, hull: 140, hullMax: 140, radius: 6 }).id;
  sim.registry.get('world').enterSector(HELIOS);
  const spent = [];
  sim.bus.on('mining:rockSpent', (p) => spent.push(p.id));
  return { sim, state, spent, drones: sim.registry.get('automation'), world: sim.registry.get('world') };
}
const slotRow = (state, slot) => [...state.world.asteroidField.rocks, ...state.entityList]
  .find((r) => r.alive !== false && r.liveEntityId == null && r.data?.fieldId === FIELD && r.data.asteroidSlotId === slot);
const ledgerRow = (state, slot) => Object.values(state.world.resourceBodies.byId).find((r) => r.fieldId === FIELD && r.slotId === slot);
function liveRock(t, slot) {
  const rock = promoteAsteroidFieldRock(t.state, slotRow(t.state, slot).id, t.world.helpers);
  assert.ok(rock && rock.alive, slot);
  return rock;
}
function leaveAndReturn(t) {
  t.world._demoteSectorToRecordOnly(HELIOS);
  t.world.enterSector(CERES);
  t.world._demoteSectorToRecordOnly(CERES);
  t.world.enterSector(HELIOS);
}

test('a rock a drone finishes is written off once, leaves its core, and is still spent on return', () => {
  const t = boot();
  const rock = liveRock(t, '5');
  const ore = rock.data.oreHP;
  let cut = 0;
  for (let i = 0; i < 400 && rock.alive; i++) cut += t.drones._chipAsteroid(rock, { mineRate: 1 }, 1);
  assert.equal(rock.alive, false);
  assert.equal(cut, ore, 'exactly the ore the rock held');
  assert.deepEqual(t.spent, [rock.id]);
  assert.equal(ledgerRow(t.state, '5').outcome, 'depleted');
  assert.equal(fieldMemoryReadout(t.state, FIELD).destroyedCount, 1, 'the belt counts it once');
  assert.equal(slotRow(t.state, '5').data.spentCore, true, 'a worked-out core is left at the slot');
  assert.equal(t.drones._chipAsteroid(rock, { mineRate: 1 }, 1), 0, 'a second drone gets nothing out of it');
  leaveAndReturn(t);
  assert.equal(slotRow(t.state, '5').data.spentCore, true, 'coming back does not refill it');
  t.sim.dispose();
});

test('a rock a drone half mined is still half mined on return, and shows it', () => {
  const t = boot();
  const rock = liveRock(t, '6');
  const max = rock.data.oreHPMax;
  t.drones._chipAsteroid(rock, { mineRate: max / 28 }, 1);
  assert.ok(Math.abs(rock.data.oreHP - max / 2) < 1e-6);
  assert.ok(Math.abs(rock.data.miningWear - 0.5) < 1e-6, 'the wear shows on the rock');
  assert.deepEqual(t.spent, []);
  leaveAndReturn(t);
  const back = slotRow(t.state, '6');
  assert.ok(Math.abs(back.data.oreHP - max / 2) < 1e-3, `${back.data.oreHP} of ${max}`);
  t.sim.dispose();
});

test('drones leave rocks with machines built in and lattice cells alone, and pick the next rock', () => {
  const t = boot();
  const at = { x: 60000, z: 60000 };
  const spawn = (dx, data) => t.sim.spawn({ type: 'asteroid', pos: { x: at.x + dx, z: at.z }, radius: 8, hull: 100, hullMax: 100,
    data: { oreHP: 100, oreHPMax: 100, yieldU: 10, ...data } });
  const built = spawn(20, { siteAnchored: true, siteId: 'site_1' });
  const lattice = spawn(40, { opticStructureId: 'lattice_1' });
  const plain = spawn(60, {});
  for (const rock of [built, lattice]) {
    assert.equal(t.drones._chipAsteroid(rock, { mineRate: 1 }, 1), 0);
    assert.equal(rock.data.oreHP, 100);
  }
  assert.equal(t.drones._nearestAsteroid(at, 400), plain);
  t.sim.dispose();
});
