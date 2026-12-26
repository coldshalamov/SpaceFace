// PL-285 The fare pool: the tow the player paid ahead for is delivered on the real defeat path.
//   combat.kill(player)        -> receipt with the recovery plan, then `player:death`
//   farePool                   -> spends the fare, sends `plants:pl285:rescueDue`
//   combat                     -> takes the fee off that wreck's plan
//   `player:recoveryRequested` -> the berth charges what the report said
// Run:
//   node --test test/pl285-prepaid-tow.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import { hash32, mulberry32 } from '../src/core/rng.js';
import { createSimulation } from '../src/core/sim.js';
import { combat } from '../src/systems/combat.js';
import { createFarePool, RESCUE_DUE_NOTE } from '../src/systems/plants/farePool.js';

const HELIOS = { stationId: 'station_helios', pos: { x: 320, z: -80 } };

function pooled({ covered = true, difficulty = 'standard' } = {}) {
  const sim = createSimulation({
    seed: 5,
    systems: [combat],
    helpers: { hash32, mulberry32, voice: { say: () => true } },
  });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.combat = state.combat || {};
  state.settings = { gameplay: { difficulty } };
  state.story = { flags: covered ? { plantsPl285Covered: true } : {} };
  state.player = {
    credits: 5000,
    insurance: { rate: 0.6, deductibleCr: 500, insuredModules: false, lastStationId: HELIOS.stationId },
    ownedShips: [{ defId: 'ship_kestrel', fittings: [] }],
    activeShipIndex: 0,
    cargo: { items: {}, capVolume: 1000, capMass: 1000, usedVolume: 0, usedMass: 0 },
  };
  state.world = { currentSectorId: 'sector_helios_prime', activeSector: { stations: [HELIOS] } };
  const player = sim.spawn({
    type: 'ship', pos: { x: 8, z: -4 }, hull: 140, hullMax: 140, data: { defId: 'ship_kestrel' },
  });
  state.playerId = player.id;
  const attacker = sim.spawn({ type: 'ship', pos: { x: 0, z: 80 }, team: 1 });
  const pool = createFarePool();
  pool.init({ state, bus, helpers: {} });
  const charges = [], respawns = [];
  bus.on('economy:chargeCredits', (p) => charges.push(p.amount));
  bus.on('player:respawn', (p) => respawns.push(p));
  const die = () => sim.registry.get('combat').kill(player, attacker.id, {});
  const recover = () => bus.emit('player:recoveryRequested', {});
  return { state, bus, charges, respawns, die, recover };
}

test('a paid fare makes the next tow free, once', () => {
  const h = pooled();
  h.die();
  const plan = h.state.combat.lastPlayerDefeat.recovery;
  assert.equal(plan.costCr, 0, 'the after-action report shows a free tow');
  assert.equal(plan.coverageNote, RESCUE_DUE_NOTE, 'and says who paid');
  assert.equal(h.state.story.flags.plantsPl285Covered, false, 'the fare is spent');
  h.recover();
  assert.equal(h.respawns.length, 1);
  assert.equal(h.respawns[0].costCr, 0);
  assert.deepEqual(h.charges, [], 'the berth charges nothing');

  h.die();
  assert.equal(h.state.combat.lastPlayerDefeat.recovery.costCr, 500, 'the next wreck pays as usual');
  h.recover();
  assert.deepEqual(h.charges, [500]);
});

test('no paid fare, no free tow', () => {
  const h = pooled({ covered: false });
  h.die();
  h.recover();
  assert.deepEqual(h.charges, [500]);
});

test('an Ironman death does not spend the fare', () => {
  const h = pooled({ difficulty: 'ironman' });
  h.die();
  assert.equal(h.state.story.flags.plantsPl285Covered, true);
});
