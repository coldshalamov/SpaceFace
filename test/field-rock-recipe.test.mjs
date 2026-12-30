// Every way a belt gets a rock uses one recipe, so a regrown or onward rock weighs, breaks and
// looks like the rocks beside it, and never pays ore above the sector's cap.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { ASTEROIDS, FIELDS } from '../src/data/mining.js';
import { ROCK_SUBSTANCES } from '../src/data/rockSubstances.js';
import { asteroidMass } from '../src/data/sectorPhysical.js';
import { SECTORS } from '../src/data/sectors.js';
import {
  FIELD_REGROWTH_INTERVAL_S, FIELD_REGROWTH_YIELD_SCALE, fieldDepletion, fieldMemoryReadout, recordFieldExtraction,
} from '../src/systems/fieldDepletion.js';
import { world } from '../src/systems/world.js';
import { dropAsteroidFieldSector } from '../src/world/asteroidField.js';

function arrive(sectorId) {
  const sim = createSimulation({ seed: 4242, systems: [fieldDepletion, world] });
  const { state } = sim;
  state.mode = 'flight';
  state.playerId = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, hull: 140, hullMax: 140, radius: 6 }).id;
  const system = sim.registry.get('world');
  system.enterSector(sectorId);
  return { sim, state, system, sector: SECTORS.find((s) => s.id === sectorId) };
}
const live = (state, keep) => state.entityList.filter((e) => e.type === 'asteroid' && e.alive !== false && keep(e.data));

function assertBeltRock(rock, sector, label) {
  const stuff = ROCK_SUBSTANCES[rock.data.substance];
  assert.ok(stuff, `${label}: has a substance`);
  assert.equal(rock.data.material, stuff.envMaterial, `${label}: material follows the substance`);
  assert.equal(rock.mass, Math.round(asteroidMass(sector.id, rock.data.size) * stuff.densityMult), `${label}: weighs what it is made of`);
  assert.ok(rock.data.tierCap <= FIELDS[sector.tier].tierCap, `${label}: ore cap ${rock.data.tierCap}`);
  assert.ok(Array.isArray(rock.data.seams), `${label}: has its seams`);
}

test('a regrown seam is made of the belt\'s own kinds of rock, capped like the belt', () => {
  // f_charon_1 holds a tier 4 rock type in a tier 2 sector.
  const { sim, state, system, sector } = arrive('sector_charon_expanse');
  const field = state.world.activeSector.fields.find((f) => f.id === 'f_charon_1');
  const def = ASTEROIDS.find((a) => a.id === field.type);
  assert.ok(def.tierCap > FIELDS[sector.tier].tierCap, 'this belt\'s rock type is richer than its sector allows');
  for (let i = 0; i < 6; i++) recordFieldExtraction(state, { fieldId: field.id, sectorId: sector.id, yieldU: 32 });
  const { richnessMult } = fieldMemoryReadout(state, field.id);
  for (let batch = 1; batch <= 3; batch++) {
    state.simTime = FIELD_REGROWTH_INTERVAL_S * batch;
    state.tick = 300 * batch;
    system.update(1 / 60, state);
  }
  const regrown = live(state, (d) => d.regrown === true);
  assert.ok(regrown.length >= 6, `${regrown.length} rocks grew back`);
  for (const rock of regrown) {
    assertBeltRock(rock, sector, rock.data.asteroidSlotId);
    assert.ok(rock.data.yieldU <= Math.ceil(def.yieldU[1] * richnessMult * FIELD_REGROWTH_YIELD_SCALE), 'new growth still pays less');
  }
  assert.ok(new Set(regrown.map((r) => r.data.substance)).size > 1, 'they are not all the same stuff');
  sim.dispose();
});

test('the onward cluster after a used-up belt is ordinary belt rock too', () => {
  const { sim, state, system, sector } = arrive('sector_helios_prime');
  for (let i = 0; i < 12; i++) recordFieldExtraction(state, { fieldId: 'f_helios_starter', sectorId: sector.id, yieldU: 32 });
  for (const rock of live(state, () => true)) rock.alive = false;
  dropAsteroidFieldSector(state, sector.id);
  state.simTime = 90;
  state.tick = 300;
  system.update(1 / 60, state);
  const onward = live(state, (d) => d.opportunity === true);
  assert.ok(onward.length >= 3, `${onward.length} rocks placed`);
  for (const rock of onward) {
    assertBeltRock(rock, sector, rock.data.asteroidSlotId);
    assert.deepEqual([rock.radius, rock.hull, rock.data.yieldU], [8, 200, 12], 'the same size and pay as before');
  }
  assert.ok(new Set(onward.map((r) => r.data.substance)).size > 1, 'they are not all the same stuff');
  sim.dispose();
});
