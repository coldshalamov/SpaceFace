// The light swarm's group in the render table: packed f32, its own counts and origin, never holds a frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import {
  createRenderTable, createRenderTableWriter, createRenderTableReader, renderTableByteLength, fillLightPicture,
  RENDER_TABLE_VERSION, RENDER_LIGHT_STRIDE, RENDER_LIGHT_SHOT_STRIDE, RENDER_LIGHT_CAPACITY,
  RENDER_LIGHT_SHOT_CAPACITY, RENDER_PROJECTILE_STRIDE,
} from '../src/core/renderTable.js';

// A stand-in for battleCore's world: same header cells (13 shots, 17 rows), same picture block.
function fakeBattle(rows, shots, tick, { picture = RENDER_LIGHT_CAPACITY } = {}) {
  const h = new Uint32Array(64);
  const p = new Float32Array(picture * RENDER_LIGHT_STRIDE + RENDER_LIGHT_SHOT_CAPACITY * RENDER_LIGHT_SHOT_STRIDE);
  const world = {
    h, p, caps: { picture },
    call: { publish() { h[17] = rows; h[13] = shots; p.fill(tick, 0, rows * RENDER_LIGHT_STRIDE); p.fill(-tick, picture * RENDER_LIGHT_STRIDE, picture * RENDER_LIGHT_STRIDE + shots * RENDER_LIGHT_SHOT_STRIDE); } },
  };
  return { world, originX: 1000 + tick, originZ: -2000 - tick };
}

function stateAt(tick, extra = {}) {
  const entities = new Map([[1, { id: 1, occupantGeneration: 1, alive: true, pos: { x: tick, y: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 }]]);
  return { tick, simTime: tick / 60, entities, playerId: 1, ...extra };
}
const groups = { light: fillLightPicture };
const write = (writer, state) => writer.writeTick(state, state.tick, state.simTime, 0);

function make(options) {
  const table = createRenderTable({ capacity: 4, shared: false, ...options });
  return { table, writer: createRenderTableWriter(table, { groups }), reader: createRenderTableReader(table) };
}

function check(reader, slot, rows, shots, tick) {
  const light = reader.readLight(slot);
  assert.equal(light.count, rows);
  assert.equal(light.shotCount, shots);
  assert.equal(light.originX, 1000 + tick);
  assert.equal(light.originZ, -2000 - tick);
  for (let i = 0; i < rows * RENDER_LIGHT_STRIDE; i++) if (light.data[i] !== tick) assert.fail(`row cell ${i}: ${light.data[i]} at tick ${tick}`);
  for (let i = 0; i < shots * RENDER_LIGHT_SHOT_STRIDE; i++) if (light.shots[i] !== -tick) assert.fail(`shot cell ${i}: ${light.shots[i]} at tick ${tick}`);
}

test('version moved, and the default table is the size the writer and reader both compute', () => {
  assert.equal(RENDER_TABLE_VERSION, 13);
  const table = createRenderTable({ shared: false });
  assert.equal(table.buffer.byteLength, renderTableByteLength());
  assert.equal(table.buffer.byteLength, renderTableByteLength(table.capacity, table.slotCount, table));
  assert.equal(table.lightCapacity, RENDER_LIGHT_CAPACITY);
});

test('write and read: rows, shots and origin belong to their tick, and a bracket has both ticks', () => {
  const { writer, reader } = make();
  write(writer, stateAt(10, { battle: fakeBattle(500, 30, 10) }));
  write(writer, stateAt(11, { battle: fakeBattle(499, 31, 11) }));
  const br = reader.bracket(10.5 / 60, {});
  check(reader, br.slotA, 500, 30, 10);
  check(reader, br.slotB, 499, 31, 11);
  assert.equal(reader.lightDrops(), 0);
});

test('wrap: the ring is lapped several times and every slot still carries its own tick', () => {
  const { writer, reader } = make();
  for (let t = 1; t <= 40; t++) {
    write(writer, stateAt(t, { battle: fakeBattle(t * 7 % 90, t % 13, t) }));
    check(reader, reader.latest({}).slot, t * 7 % 90, t % 13, t);
  }
});

test('zero rows: no battle, an emptied battle and a reused slot all read as nothing', () => {
  const { writer, reader } = make();
  for (let t = 1; t <= 8; t++) write(writer, stateAt(t, { battle: fakeBattle(20, 4, t) }));
  for (let t = 9; t <= 24; t++) {
    write(writer, stateAt(t, t % 2 ? {} : { battle: fakeBattle(0, 0, t) }));
    const light = reader.readLight(reader.latest({}).slot);
    assert.equal(light.count, 0);
    assert.equal(light.shotCount, 0);
  }
});

test('full rows and full shots fit with room for the rows beside them', () => {
  const { writer, reader } = make();
  write(writer, stateAt(3, { battle: fakeBattle(RENDER_LIGHT_CAPACITY, RENDER_LIGHT_SHOT_CAPACITY, 3) }));
  write(writer, stateAt(4, { battle: fakeBattle(RENDER_LIGHT_CAPACITY, RENDER_LIGHT_SHOT_CAPACITY, 4) }));
  const br = reader.bracket(3.5 / 60, {});
  check(reader, br.slotA, RENDER_LIGHT_CAPACITY, RENDER_LIGHT_SHOT_CAPACITY, 3);
  check(reader, br.slotB, RENDER_LIGHT_CAPACITY, RENDER_LIGHT_SHOT_CAPACITY, 4);
  assert.equal(br.slotB.rows[3], 4, 'the body row beside it is untouched');
  assert.equal(reader.readProjectiles(br.slotB).count, 0);
  assert.equal(reader.lightDrops(), 0);
});

test('tear: copies are private, so the writer lapping the slot does not change what was read', () => {
  const { writer, reader } = make();
  write(writer, stateAt(1, { battle: fakeBattle(64, 8, 1) }));
  const held = reader.latest({}).slot;
  for (let t = 2; t <= 9; t++) write(writer, stateAt(t, { battle: fakeBattle(64, 8, t) }));
  check(reader, held, 64, 8, 1);
});

test('frame not held: a throwing filler or an impossible count publishes the tick and counts it', () => {
  const { writer, reader } = make({ lightCapacity: 8, lightShotCapacity: 8 });
  write(writer, stateAt(1, { battle: fakeBattle(8, 8, 1, { picture: 8 }) }));
  const boom = fakeBattle(8, 8, 2);
  boom.world.call.publish = () => { throw new Error('boom'); };
  assert.equal(write(writer, stateAt(2, { battle: boom })), 1, 'the body row still published');
  let slot = reader.latest({}).slot;
  assert.equal(slot.tick, 2);
  assert.equal(reader.readLight(slot).count, 0);
  assert.equal(slot.groupOverflow, 0, 'the page refuses a combat slot with any bit set');

  assert.equal(write(writer, stateAt(3, { battle: fakeBattle(9, 2, 3) })), 1);
  slot = reader.latest({}).slot;
  assert.equal(slot.tick, 3);
  assert.equal(reader.readLight(slot).count, 8, 'clamped to the table, never past it');
  assert.equal(slot.groupOverflow, 0);
  assert.equal(slot.rows[3], 3);
  const stats = writer.getStats();
  assert.equal(stats.overflowHeld, 0);
  assert.equal(stats.lightErrors, 1);
  assert.equal(stats.lightDrops, 2);
  assert.equal(reader.lightDrops(), 2);
  assert.deepEqual(Object.keys(writer.expansionNeed()), ['rows', 'beams', 'tether', 'projectiles'], 'light never asks for a larger table');
});

if (!isMainThread) {
  const writer = createRenderTableWriter(workerData.descriptor, { groups });
  const nap = new Int32Array(new SharedArrayBuffer(4));
  for (let t = 1; t <= workerData.ticks; t++) {
    if (t % 10 === 0) Atomics.wait(nap, 0, 0, 1);
    write(writer, stateAt(t, { battle: fakeBattle(300 + t % 200, t % 100, t) }));
  }
  parentPort.postMessage('done');
} else {
  test('tear across threads: every copy read while the writer runs is from one tick', async () => {
    const descriptor = createRenderTable({ capacity: 4, shared: true });
    assert.ok(descriptor.shared);
    const reader = createRenderTableReader(descriptor);
    const worker = new Worker(new URL(import.meta.url), { workerData: { descriptor, ticks: 1500 } });
    let finished = false;
    worker.on('message', () => { finished = true; });
    let reads = 0;
    const deadline = Date.now() + 30000;
    while (!finished && Date.now() < deadline) {
      const slot = reader.latest({}).slot;
      if (slot) {
        const t = slot.tick;
        check(reader, slot, 300 + t % 200, t % 100, t);
        reads++;
      }
      if (reads % 50 === 0) await new Promise((r) => setImmediate(r));
    }
    await new Promise((r) => { if (finished) r(); else worker.once('message', r); });
    await worker.terminate();
    assert.ok(reads > 5);
  });
}

test('a battle built for another row width is refused, not drawn across', () => {
  const world = { caps: { picture: 4, shots: 4 }, h: new Uint32Array(64), p: new Float32Array(4 * 16 + 4 * 8), call: { publish() {} } };
  assert.throws(() => fillLightPicture({ battle: { world } }, { rows: new Float32Array(8), shots: new Float32Array(8) }), /row width/);
});

test('the origin is read from the shape systems/battle.js keeps', () => {
  const battle = { ...fakeBattle(1, 0, 3), origin: { x: 512, z: -64 } };
  const out = { rows: new Float32Array(RENDER_LIGHT_STRIDE), shots: new Float32Array(0) };
  fillLightPicture({ battle }, out);
  assert.deepEqual([out.originX, out.originZ, out.rowCount], [512, -64, 1]);
});
