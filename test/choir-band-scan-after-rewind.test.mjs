import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { CHOIR_SITES } from '../src/data/factions/choir.js';
import { choirResonance } from '../src/systems/faction_choir.js';

test('Vesta sites respect the scan interval and rise on the first update after loading an earlier save', t => {
  const sim = createSimulation({ seed: 620, systems: [choirResonance] });
  t.after(() => sim.dispose());
  const { state, registry } = sim;
  const owner = registry.get('choirResonance');
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_vesta_forge';
  state.simTime = 10;
  const earlier = owner.serialize();
  const tick = () => owner.update(1 / 60, state);
  state.simTime = 900;
  tick();
  const shrine = state.entityList.find(e => e.data?.choirShrine);
  assert.ok(shrine);
  const liveShrine = () => state.entityList.find(e => e.alive !== false
    && e.data?.choirSiteId === shrine.data.choirSiteId);
  // Missing from the loaded roster, with no death receipt imposing a re-raise delay.
  shrine.alive = false;
  state.simTime += CHOIR_SITES.scanGapS / 2;
  tick();
  assert.equal(liveShrine(), undefined);
  state.simTime = 10;
  owner.deserialize(earlier);
  tick();
  assert.ok(liveShrine());
  assert.equal(owner._siteScanAt, 10 + CHOIR_SITES.scanGapS);
});
