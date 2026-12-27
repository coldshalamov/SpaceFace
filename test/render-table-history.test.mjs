import assert from 'node:assert/strict';
import test from 'node:test';
import { SIM_DT } from '../src/core/clock.js';
import { createRenderTable, createRenderTableReader, createRenderTableWriter } from '../src/core/renderTable.js';

test('a late reader brackets the newest four ticks through bursts, wrap and reset', () => {
  const table = createRenderTable({ capacity: 2 });
  const reader = createRenderTableReader(table);
  const writer = createRenderTableWriter(table);
  const ship = { id: 1, pos: { x: 0, z: 0 } };
  const state = { entities: new Map([[1, ship]]) };
  function step(tick) {
    ship.pos.x = tick;
    writer.writeTick(state, tick, tick * SIM_DT, 1000 + tick * 20, null, { rate: tick % 2 ? 1 : 0.88 });
  }
  for (let tick = 1; tick <= 6; tick++) step(tick);
  const held = reader.bracket(3.25 * SIM_DT);
  assert.equal(held.slotA.tick, 3);
  assert.equal(held.slotB.tick, 4);
  for (let tick = 7; tick <= 18; tick++) step(tick);
  assert.equal(reader.bracket(0).slotA.tick, 15);
  step(19);
  step(20);
  assert.equal(reader.bracket(0).slotA.tick, 17);
  writer.reset();
  step(21);
  assert.equal(reader.bracket(0).slotA.tick, 21);
});

test('a full pending turn cannot hide the committed flight behind it or outrun its events', () => {
  const table = createRenderTable({ capacity: 1 });
  const reader = createRenderTableReader(table);
  const writer = createRenderTableWriter(table);
  const state = { entities: new Map() };
  let closed = 0, tick = 0, life = 1;
  reader.setPrefixReady((seq, end) => seq <= closed && end <= closed);
  function turn(size) {
    writer.beginTurn();
    for (let n = 0; n < size; n++) {
      tick++;
      writer.writeTick(state, tick, tick * SIM_DT, tick * 20, null, { lifecycleGeneration: life });
    }
    writer.sealTurn(tick, tick);
  }
  const samples = () => {
    const { ticks, count } = reader.readFrameTicks({});
    return ticks.slice(0, count).map(s => s.tick);
  };
  turn(4);
  assert.deepEqual(samples(), []);
  closed = 4;
  turn(4);
  assert.deepEqual(samples(), [4, 3]);
  assert.equal(reader.read(150).snapshot.tick, 4);
  closed = 8;
  const { snapshot } = reader.read(185);
  assert.equal(snapshot.tick, 8);
  turn(9);
  assert.deepEqual(samples(), [8]);
  const selection = { a: 8, b: 8, alpha: 1, publishA: snapshot.publish, publishB: snapshot.publish,
    timeA: snapshot.simTime, timeB: snapshot.simTime };
  reader.retainFramePair(selection);
  assert.equal(reader.read(350).advanced, false);
  assert.equal(snapshot.advancedAtMs, 185);
  closed = 17;
  assert.equal(reader.read(360).snapshot.tick, 17);
  assert.equal(reader.bracket(null, {}, selection).slotB.tick, 8);
  assert.deepEqual(samples(), [17, 16, 15, 14]);
  life++;
  turn(4);
  assert.deepEqual(samples(), []);
  writer.reset();
  turn(4);
  assert.deepEqual(samples(), []);
});

test('variable recipes and acquisition data reach the reader beside their rows and shots', () => {
  const ship = { id: 7, pos: { x: 0, z: 0 } };
  const state = { entities: new Map([[7, ship]]) };
  const recipes = [null, Uint8Array.of(31), Uint8Array.of(81, 82, 83, 84, 85, 86, 87, 88, 89)];
  const table = createRenderTable({ capacity: 1 });
  const writer = createRenderTableWriter(table, {
    actors: {
      begin() {}, writeActor() { return true; }, confirmPublication() {},
      playerRecipe() { return { playerRecipeKey: 1, playerRecipeBytes: recipes[state.tick] }; },
    },
    acquisition({ tick }, views) {
      views.acquisition.fill(tick, 0, 3);
      return { acquisitionLength: 3 };
    },
    groups: { projectiles({ tick }, view) { view.rows[0] = 100 + tick; return { rowCount: 1 }; } },
  });
  for (const tick of [1, 2]) {
    state.tick = ship.pos.x = tick;
    writer.writeTick(state, tick, tick * SIM_DT, 0, null, null, null, { epoch: 1 });
  }
  const { slotA, slotB } = createRenderTableReader(table).bracket(1.5 * SIM_DT);
  for (const slot of [slotA, slotB]) {
    assert.deepEqual(slot.combat.playerRecipeBytes, recipes[slot.tick]);
    assert.deepEqual(slot.combat.acquisitionBytes, new Uint8Array(3).fill(slot.tick));
    assert.equal(slot.rows[slot.combat.layout.X], slot.tick);
    assert.equal(slot.projectiles[0], 100 + slot.tick);
  }
});
