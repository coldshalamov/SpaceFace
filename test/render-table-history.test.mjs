import assert from 'node:assert/strict';
import test from 'node:test';
import { SIM_DT } from '../src/core/clock.js';
import { createRenderTable, createRenderTableReader, createRenderTableWriter } from '../src/core/renderTable.js';

test('an expired selection cannot evict a newer private copy occupying the same ring slot', () => {
  const table = createRenderTable({ capacity: 1, shared: false });
  const reader = createRenderTableReader(table);
  const writer = createRenderTableWriter(table);
  const state = { entities: new Map() };
  function write(tick) {
    writer.writeTick(state, tick, tick * SIM_DT, tick * 20);
    return reader.latest().slot;
  }
  const select = ({ tick, publish, simTime }) => ({ a: tick, b: tick, timeA: simTime, timeB: simTime,
    publishA: publish, publishB: publish, alpha: 1 });
  const entry = write(1), first = select(entry), original = entry.copySeq;
  for (let tick = 2; tick <= table.slotCount; tick++) write(tick);
  const next = write(1 + table.slotCount);
  assert.equal(next, entry, 'unheld cache entries are reused in place');
  const latest = select(next), current = entry.copySeq;
  write(2 + table.slotCount); // leave the wrapped copy unheld
  const copies = reader.getStats().copies;
  assert.equal(reader.bracket(null, {}, first), null);
  assert.equal(reader.bracket(null, {}, latest).slotB, entry);
  assert.equal(reader.getStats().copies, copies, 'a miss does not force the valid sample through a second copy');
  assert.ok(current > original && original > 0);
  assert.equal(entry.copySeq, current, 'a hit keeps the identity of the bytes');
});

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

for (const boundary of ['reset', 'lifecycle']) {
  test(`a pending ${boundary} cannot show the retired picture while its events are late`, () => {
    const table = createRenderTable({ capacity: 1 });
    const reader = createRenderTableReader(table), writer = createRenderTableWriter(table);
    const state = { entities: new Map() };
    let closed = 2, life = 1;
    reader.setPrefixReady((durable, end) => durable <= closed && end <= closed);
    const write = tick => writer.writeTick(state, tick, tick * SIM_DT, tick * 20, null,
      { lifecycleGeneration: life });
    writer.beginTurn();
    write(1);
    write(2);
    writer.sealTurn(2, 2);
    const old = reader.read(40).snapshot;
    assert.equal(reader.bracket(2 * SIM_DT).slotB.tick, 2);
    if (boundary === 'reset') writer.reset();
    else life++;
    writer.beginTurn();
    write(3);
    assert.ok(reader.read(50).snapshot === old, 'an unfinished write has not replaced the world yet');
    writer.sealTurn(3, 3);
    assert.equal(reader.readFrameTicks({}).count, 0);
    assert.equal(reader.latest().slot?.tick, undefined);
    assert.equal(reader.bracket(3 * SIM_DT).slotB?.tick, undefined);
    const waiting = reader.read(60);
    assert.equal(waiting.snapshot.valid, false);
    assert.ok(waiting.previous === null);
    assert.equal(waiting.advanced, false);
    const released = reader.peekPublish();
    writer.writeTick({ get entities() { throw new Error('failed extraction'); } }, 4, 4 * SIM_DT, 80);
    assert.equal(writer.getStats().writeErrors, 1);
    assert.equal(reader.peekPublish(), released, 'an aborted write cannot displace the released header');
    assert.equal(reader.latest().slot?.tick, undefined);
    assert.equal(reader.bracket(4 * SIM_DT).slotB?.tick, undefined);
    closed = 3;
    assert.equal(reader.latest().slot.tick, 3);
    const arrived = reader.read(70);
    assert.equal(arrived.advanced, true);
    assert.equal(arrived.snapshot.tick, 3);
    assert.equal(reader.read(100).advanced, false);
    assert.equal(arrived.snapshot.advancedAtMs, 70, 'a duplicate draw cannot refresh the picture age');
  });
}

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
