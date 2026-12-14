import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { CHOIR_BELLS, CHOIR_SITES } from '../src/data/factions/choir.js';
import { bandRadio, GHOST_DWELL_S, GHOST_SCAN_INTERVAL_S } from '../src/systems/bandRadio.js';
import { cloak } from '../src/systems/cloak.js';
import { choirResonance } from '../src/systems/faction_choir.js';

test('Vesta sites respect the scan interval and rise on the first update after loading an earlier save', t => {
  const sim = createSimulation({ seed: 620, systems: [choirResonance] });
  t.after(() => sim.dispose());
  const { state, registry } = sim;
  const owner = registry.get('choirResonance');
  const pulses = [];
  let firstRings = 0;
  sim.bus.on('choir:bellPulse', p => pulses.push(p.sourceId));
  sim.bus.on('comms:log', p => { if (p.text === CHOIR_BELLS.pulseLine) firstRings++; });
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_vesta_forge';
  state.simTime = 10;
  const earlier = owner.serialize();
  const tick = () => owner.update(1 / 60, state);
  state.simTime = 900;
  tick();
  const shrine = state.entityList.find(e => e.data?.choirShrine);
  assert.ok(shrine);
  const bells = pulses.splice(0);
  assert.ok(bells.length && firstRings === bells.length);
  const liveShrine = () => state.entityList.find(e => e.alive !== false
    && e.data?.choirSiteId === shrine.data.choirSiteId);
  // Missing from the loaded roster, with no death receipt imposing a re-raise delay.
  shrine.alive = false;
  state.simTime += CHOIR_SITES.scanGapS / 2;
  tick();
  assert.equal(liveShrine(), undefined);
  assert.deepEqual(pulses, []);
  state.simTime = 10;
  owner.deserialize(earlier);
  tick();
  assert.ok(liveShrine());
  assert.deepEqual(pulses, bells, 'the same bell IDs can pulse on the loaded clock');
  assert.equal(firstRings, 2 * bells.length);
  assert.equal(owner._siteScanAt, 10 + CHOIR_SITES.scanGapS);
});

test('the Band scans immediately after rewind and listens for the full dwell on the loaded clock', t => {
  const sim = createSimulation({ seed: 621, systems: [cloak, bandRadio] });
  t.after(() => sim.dispose());
  const { state, registry } = sim;
  const owner = registry.get('bandRadio');
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_vesta_forge';
  state.player.ownedShips = [{ fittings: ['mod_cloak_mk1'] }];
  state.player.activeShipIndex = 0;
  state.playerId = sim.spawn({ type: 'ship', team: 0, isPlayer: true }).id;
  for (const x of [500, 600]) {
    sim.spawn({ type: 'ship', team: 1, pos: { x, z: 0 },
      data: { ai: { wingId: 'pack', archetype: 'pirate', perceptionRange: 900 } } });
  }
  state.simTime = 10;
  state.input.actions = { cloakToggle: true };
  registry.get('cloak').update(1 / 60, state);
  state.input.actions.cloakToggle = false;
  const earlier = owner.serialize();
  const tick = () => owner.update(1 / 60, state);
  state.simTime = 900;
  tick();
  assert.equal(owner._ghostDwell.pack.sinceS, 900);
  state.simTime += GHOST_SCAN_INTERVAL_S / 2;
  tick();
  assert.equal(owner._nextGhostScanAtS, 900 + GHOST_SCAN_INTERVAL_S);
  state.simTime = 10;
  owner.deserialize(earlier);
  tick();
  assert.equal(owner._nextGhostScanAtS, 10 + GHOST_SCAN_INTERVAL_S);
  assert.equal(owner._ghostDwell.pack.sinceS, 10);
  assert.equal(state.bandRadio.ghost.overheard.pack, undefined);
  state.simTime += GHOST_DWELL_S;
  tick();
  assert.equal(state.bandRadio.ghost.overheard.pack.atS, state.simTime);
});
