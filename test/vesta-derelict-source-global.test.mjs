import assert from 'node:assert/strict';
import test from 'node:test';

import { VESTA_DERELICT_SALVAGE_SOURCE as SOURCE, zonesForSector } from '../src/data/sectorZones.js';
import { sectorLocalToGlobalForSector, sectorMembershipAtGlobal } from '../src/data/sectorCoordinates.js';
import { createSimulation } from '../src/core/sim.js';
import { salvage } from '../src/systems/salvage.js';

test('Dead Freighter Drift places its wreck, point and scavenger field together inside Vesta', (t) => {
  const sectorId = 'sector_vesta_forge';
  const sim = createSimulation({ seed: 4242, systems: [salvage] });
  t.after(() => sim.dispose());
  const zone = zonesForSector(sectorId).find((entry) => entry.id === SOURCE.zoneId);
  let field;
  sim.bus.on('wreckField:source', (event) => {
    if (event.zoneId === zone.id) field = event;
  });
  sim.state.world.currentSectorId = sectorId;
  sim.bus.emit('sector:enter', { sectorId });

  const point = sim.state.salvage.points.find((row) => row.sourceKey === SOURCE.sourceKey);
  const wreck = sim.state.entities.get(point.entityId);
  assert.equal(wreck.type, 'wreck');
  assert.deepEqual(wreck.data.salvagePool, { cmdty_scrap_metal: 8 });
  const expected = sectorLocalToGlobalForSector({ x: 930, z: -1290 }, sectorId);
  assert.deepEqual({ x: wreck.pos.x, z: wreck.pos.z }, expected);
  assert.deepEqual(point.pos, expected);
  assert.deepEqual(field.pos, expected);
  assert.equal(sectorMembershipAtGlobal(wreck.pos), sectorId);
  const center = sectorLocalToGlobalForSector(zone.center, sectorId);
  assert.ok(Math.hypot(wreck.pos.x - center.x, wreck.pos.z - center.z) <= zone.radius);
});
