// The picture draws beams, the tether line and bolts from the render table: the real fillers write
// them with the poses, the real views read them back from the same slot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRenderTable, createRenderTableWriter, createRenderTableReader } from '../src/core/renderTable.js';
import { createCombatBeamDrawView, fillCombatBeamRows } from '../src/runtime/combatBeamFrames.js';
import { createCommittedLineView, fillCommittedLine } from '../src/runtime/combatLineFrames.js';
import { createProjectileDrawView, createProjectileDrawWriter } from '../src/runtime/projectileDrawFrames.js';
import { SHIPPED_WEAPONS } from '../src/data/weapons.js';

const beamWeapon = SHIPPED_WEAPONS.find((def) => def.id === 'wpn_beam_laser_m')?.id ?? SHIPPED_WEAPONS[0].id;

function fixture(tick, { beam = true, boltX = 10 } = {}) {
  const entities = new Map();
  entities.set(1, { id: 1, occupantGeneration: 1, alive: true, type: 'ship', pos: { x: tick, y: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, team: 1 });
  const bolt = {
    id: 40, occupantGeneration: 3, alive: true, type: 'projectile', pos: { x: boltX + tick, y: 0.3, z: 4 },
    vel: { x: 60, y: 0, z: 0 }, rot: 0, radius: 1, team: 1, ownerId: 1, data: { weaponId: beamWeapon }, flags: {},
  };
  entities.set(bolt.id, bolt); // the writer adopts live bolts from the world's own map
  return {
    tick, simTime: tick / 60, entities, playerId: 1, entityList: [bolt],
    combat: { beams: beam ? [{ ownerId: 1, sourceLife: 1, beamBurst: 2, weaponId: beamWeapon, beamKey: '1:0',
      from: { x: tick, z: 0 }, to: { x: tick + 30, z: 0 } }] : [] },
  };
}

test('a beam and the bolts arrive from the table slot the poses were written in', () => {
  const table = createRenderTable({ capacity: 16, shared: false });
  const writer = createRenderTableWriter(table, {
    groups: { beams: fillCombatBeamRows, tether: fillCommittedLine, projectiles: createProjectileDrawWriter() },
  });
  const reader = createRenderTableReader(table);
  const beams = createCombatBeamDrawView();
  const line = createCommittedLineView();
  const bolts = createProjectileDrawView();
  const feed = () => {
    const { slot } = reader.latest({});
    return [beams.applyTable(slot), line.applyTable(slot, 7), bolts.applyTable(slot, 7), slot];
  };

  writer.writeTick(fixture(10), 10, 10 / 60, 0);
  const [beamApplied, , boltApplied, slot] = feed();
  assert.equal(slot.tick, 10);
  assert.equal(beamApplied, true);
  assert.equal(boltApplied, true);
  assert.equal(beams.beams.length, 1);
  assert.equal(beams.beams[0].from.x, 10, 'the beam is from the same tick as the pose row');
  assert.equal(beams.tick, 10);
  assert.equal(line.managed, true, 'no tether this tick: the line is managed and empty');
  assert.equal(line.tether, null);
  bolts.presentAt(10 / 60);
  assert.equal(bolts.entities.length, 1);
  assert.equal(bolts.entities[0].worldEpoch, 7, 'bolts carry the combat actors world epoch, not the table epoch');
  assert.equal(bolts.entities[0].pos.x, 20);

  // The same slot again is not a new commit.
  const [again] = feed();
  assert.equal(again, false);

  writer.writeTick(fixture(11, { beam: false, boltX: 10 }), 11, 11 / 60, 0);
  feed();
  assert.equal(beams.beams.length, 0, 'a beam that stopped is gone with its tick');
  bolts.presentAt(11 / 60);
  assert.equal(bolts.entities[0].pos.x, 21);
});

test('a dropped group is held, never drawn as empty', () => {
  const beams = createCombatBeamDrawView();
  const slot = { valid: true, epoch: 1, publish: 1, tick: 1, simTime: 1 / 60, groupOverflow: 1, beamCount: 0, beams: new Float64Array(0) };
  assert.equal(beams.applyTable(slot), false);
  assert.equal(beams.sequence, 0);
});
