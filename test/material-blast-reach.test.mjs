import test from 'node:test';
import assert from 'node:assert/strict';
import { environmentMaterials, environmentBodyRef } from '../src/systems/environmentMaterials.js';

test('a rock the physics never takes up is owed nothing half a second after the blast', () => {
  const rock = { id: 'field:7', type: 'asteroid', alive: true, pos: { x: 900, z: 0 }, radius: 6,
    homeSectorId: 'sector_a', data: { fieldId: 'field', asteroidSlotId: 7 } };
  const system = Object.create(environmentMaterials);
  system.helpers = {};
  system.state = { mode: 'flight', simTime: 10, entities: new Map(), entityList: [],
    world: { asteroidField: { rocks: [rock] } }, materialReactions: [],
    materialBlasts: [{ sourceId: 3, until: 10.5, origin: null,
      pending: [{ ref: environmentBodyRef(rock), direction: { x: 1, z: 0 }, fall: 1 }] }] };
  system._resolve = (ref, promote = false) => (promote ? null : rock); // on the chart, never in the physics
  system._drainBlasts();
  assert.equal(system.state.materialBlasts.length, 1, 'it keeps trying at first');
  system.state.simTime = 10.6;
  system._drainBlasts();
  assert.deepEqual(system.state.materialBlasts, [], 'then lets the rock go');
});
