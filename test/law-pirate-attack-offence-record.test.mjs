// A priced offence is the PILOT's record. It shapes how the law answers the pilot's own offences and
// must not thin the patrol that answers a pirate attacking them: with one offence on file the
// high-security ladder used to give a pirate attack no responders at all.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { heat } from '../src/systems/heat.js';

const HELIOS = 'sector_helios_prime';
const STATION_POS = { x: -920, z: 1080 };

function pirateAttack(offenceCount) {
  const sim = createSimulation({ seed: 47, systems: [spawnBudget, lawSecurity, heat] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = HELIOS;
  state.world.sectors[HELIOS] = { id: HELIOS, factionId: 'faction_scn', security: 0.98, tier: 0 };
  state.simTime = 120;
  state.tick = 7200;
  if (offenceCount != null) state.player.heatOffenceCount = offenceCount;
  sim.spawn({
    type: 'station', team: 2, factionId: 'faction_scn', pos: { ...STATION_POS }, radius: 60,
    data: { stationId: 'station_coalition', dockRadius: 90, factionId: 'faction_scn' },
  });
  const player = sim.spawn({
    type: 'ship', team: 0, factionId: 'faction_free', isPlayer: true,
    pos: { x: STATION_POS.x + 180, z: STATION_POS.z + 40 }, hull: 100, hullMax: 100,
  });
  state.playerId = player.id;
  const pirate = sim.spawn({
    type: 'ship', team: 1, factionId: 'faction_reavers',
    pos: { x: player.pos.x + 200, z: player.pos.z }, hull: 100, hullMax: 100, data: { ai: { lawful: false } },
  });

  bus.emit('combat:damage', { attackerId: pirate.id, targetId: player.id, applied: 8, amount: 8, kind: 'energy' });
  sim.runTicks(60 * 6);

  const incident = Object.values(state.lawSecurity.incidents)[0];
  return { cause: incident?.cause, responders: incident?.responderIds.length };
}

test('patrols answer a pirate attack in full whatever is on the pilot\'s own record', () => {
  const clean = pirateAttack(null);
  assert.deepEqual(clean, { cause: 'hostile_fire', responders: 3 });
  for (const offences of [1, 2, 3]) {
    assert.deepEqual(pirateAttack(offences), clean, `with ${offences} offence(s) on the record`);
  }
});
