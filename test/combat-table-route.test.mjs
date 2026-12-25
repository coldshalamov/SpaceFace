// The bolts are drawn from the render table: a tick over its bolt cap, or a filler that throws, holds
// the last good frame instead of blinking or shortening it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectileDrawView, createProjectileDrawWriter } from '../src/runtime/projectileDrawFrames.js';
import {
  createRenderTable, createRenderTableReader, createRenderTableWriter, RENDER_PROJECTILE_CAPACITY,
} from '../src/core/renderTable.js';

test('more live bolts than the table holds holds the last good frame until the group fits again', () => {
  assert.equal(RENDER_PROJECTILE_CAPACITY, 4096);
  const total = RENDER_PROJECTILE_CAPACITY + 50;
  const bolts = [];
  for (let id = 1; id <= total; id++) {
    bolts.push({
      id: 1000 + id, occupantGeneration: 1, type: 'projectile', alive: true, ownerId: 1, radius: 0.5, team: 1,
      pos: { x: 0, y: 0, z: 0 }, vel: { x: 10, y: 0, z: 0 }, data: { weaponId: 'wp_pulse_pistol' },
    });
  }
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table, { groups: { projectiles: createProjectileDrawWriter() } });
  const reader = createRenderTableReader(table);
  const view = createProjectileDrawView();
  const tickState = (tick, x, count = bolts.length) => {
    for (const b of bolts) b.pos.x = x;
    return { tick, simTime: tick / 60, entities: new Map(), playerId: 1, entityIndex: { ready: true, projectiles: bolts.slice(0, count) } };
  };
  writer.writeTick(tickState(10, 1, RENDER_PROJECTILE_CAPACITY), 10, 10 / 60, 0);
  let slot = reader.latest({}).slot;
  assert.equal(slot.tick, 10);
  assert.equal(slot.projectileCount, RENDER_PROJECTILE_CAPACITY);
  assert.equal(slot.groupOverflow, 0, 'no overflow bit on the good tick');
  assert.equal(view.applyTable(slot, 1), true);
  view.presentAt(10 / 60);
  assert.equal(view.entities.length, RENDER_PROJECTILE_CAPACITY);
  assert.equal(view.entities[0].pos.x, 1);
  // Past the cap the whole tick is held (LIFE-28 resync law): the slot is never released
  // as newest, so readers keep the last good frame instead of a short one.
  writer.writeTick(tickState(11, 5), 11, 11 / 60, 0);
  assert.equal(writer.getStats().groupDrops, 1);
  slot = reader.latest({}).slot;
  assert.equal(slot.tick, 10, 'the overflow tick is held: readers still see the last good tick');
  assert.equal(slot.projectileCount, RENDER_PROJECTILE_CAPACITY);
  assert.equal(view.applyTable(slot, 1), false, 'the held slot is not re-applied');
  view.presentAt(10 / 60);
  assert.equal(view.entities[0].pos.x, 1, 'the bolts hold on the last good frame');
  writer.writeTick(tickState(12, 5, RENDER_PROJECTILE_CAPACITY), 12, 12 / 60, 0);
  slot = reader.latest({}).slot;
  assert.equal(slot.tick, 12);
  assert.equal(view.applyTable(slot, 1), true, 'a tick that fits again is taken');
  view.presentAt(12 / 60);
  assert.equal(view.entities.length, RENDER_PROJECTILE_CAPACITY);
  assert.equal(view.entities[0].pos.x, 5);
});

test('an error tick holds the bolts on screen; the next good tick moves them', () => {
  const bolt = {
    id: 24, occupantGeneration: 1, type: 'projectile', alive: true, ownerId: 2, radius: 0.5, team: 1,
    pos: { x: 1, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, data: { weaponId: 'wp_pulse_pistol' },
  };
  const table = createRenderTable({ capacity: 4, shared: false });
  const fill = createProjectileDrawWriter();
  let calls = 0;
  const writer = createRenderTableWriter(table, {
    groups: {
      projectiles: (state, columns) => {
        calls++;
        if (calls === 2) throw new Error('projectile filler error');
        return fill(state, columns);
      },
    },
  });
  const reader = createRenderTableReader(table);
  const view = createProjectileDrawView();
  const state = (tick, x) => {
    bolt.pos.x = x;
    return {
      tick, simTime: tick / 60, entities: new Map(), playerId: 1,
      entityIndex: { ready: true, projectiles: [bolt] },
    };
  };
  writer.writeTick(state(10, 1), 10, 10 / 60, 0);
  let slot = reader.latest({}).slot;
  assert.equal(view.applyTable(slot, 1), true);
  view.presentAt(10 / 60);
  assert.equal(view.entities.length, 1);
  assert.equal(view.entities[0].pos.x, 1);
  writer.writeTick(state(11, 3), 11, 11 / 60, 0);
  slot = reader.latest({}).slot;
  assert.equal(slot.tick, 10, 'the error tick is held: readers still see the last good tick');
  assert.equal(slot.projectileCount, 1);
  assert.equal(view.applyTable(slot, 1), false, 'the held last-good slot is not re-applied');
  view.presentAt(11 / 60);
  assert.equal(view.entities.length, 1, 'the live bolt stays drawn');
  assert.equal(view.entities[0].pos.x, 1, 'the held frame did not move');
  writer.writeTick(state(12, 5), 12, 12 / 60, 0);
  slot = reader.latest({}).slot;
  assert.equal(view.applyTable(slot, 1), true, 'the next good tick is taken');
  view.presentAt(12 / 60);
  assert.equal(view.entities.length, 1);
  assert.equal(view.entities[0].pos.x, 5);
});
