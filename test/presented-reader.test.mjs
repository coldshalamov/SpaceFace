// presentedFromTable: the one reader over the render table at the presented moment.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRenderTable, createRenderTableReader, createRenderTableWriter } from '../src/core/renderTable.js';
import { presentedFromTable } from '../src/render/presentedFrameRecord.js';

const DT = 1 / 60;
const body = (id, x, z, gen = id * 10, rot = 0) => ({
  id, type: 'ship', alive: true, pos: { x, y: 0, z }, vel: { x: 0, y: 0, z: 0 }, rot, occupantGeneration: gen, data: null,
});

function rig() {
  const table = createRenderTable({ capacity: 16, shared: false });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const state = { entities: new Map(), tick: 0, simTime: 0 };
  const put = (tick, bodies) => {
    state.entities = new Map(bodies.map((b) => [b.id, b]));
    writer.writeTick(state, tick, tick * DT, tick);
  };
  return { table, writer, reader, put };
}

test('interpolates between the two bracketing ticks', () => {
  const { reader, put } = rig();
  put(1, [body(1, 0, 0)]);
  put(2, [body(1, 10, 20)]);
  const out = {};
  assert.ok(presentedFromTable(reader, 1.25 * DT, 1, 10, out));
  assert.ok(Math.abs(out.x - 2.5) < 1e-9 && Math.abs(out.z - 5) < 1e-9);
});

test('a stall holds the newest tick and never extrapolates', () => {
  const { reader, put } = rig();
  put(1, [body(1, 0, 0)]);
  put(2, [body(1, 10, 0)]);
  const out = {};
  presentedFromTable(reader, 2 * DT + 5, 1, 10, out);
  assert.equal(out.x, 10);
  presentedFromTable(reader, -5, 1, 10, out);
  assert.equal(out.x, 0, 'before the oldest tick holds the oldest, never lerps backward');
});

test('a body absent from the older tick, or a new generation, is held not lerped', () => {
  const { reader, put } = rig();
  put(1, [body(1, 0, 0), body(2, 500, 500)]);
  put(2, [body(1, 10, 0), body(3, 7, 7)]); // id 2 gone, id 3 new
  const out = {};
  presentedFromTable(reader, 1.5 * DT, 3, 30, out);
  assert.equal(out.x, 7, 'new id has only the newer row');
  assert.equal(presentedFromTable(reader, 1.5 * DT, 2, 20, out), null, 'gone id reads null');
  put(3, [body(1, 20, 0, 99)]); // id 1 respawned with a new generation
  presentedFromTable(reader, 2.5 * DT, 1, 99, out);
  assert.equal(out.x, 20, 'the old life is never blended into the new one');
});

test('never interpolates across an epoch change', () => {
  const { table, put, reader } = rig();
  put(1, [body(1, 0, 0)]);
  put(2, [body(1, 10, 0)]);
  createRenderTableWriter(table).writeTick({ entities: new Map([[1, body(1, 1000, 0)]]), tick: 3, simTime: 0 }, 3, 3 * DT, 3);
  const out = {};
  presentedFromTable(reader, 2.5 * DT, 1, 10, out);
  assert.equal(out.x, 1000);
});

test('a teleport-sized hop draws the arriving pose', () => {
  const { reader, put } = rig();
  put(1, [body(1, 0, 0)]);
  put(2, [body(1, 5000, 0)]);
  const out = {};
  presentedFromTable(reader, 1.5 * DT, 1, 10, out);
  assert.equal(out.x, 5000);
});

test('heading takes the short way round', () => {
  const { reader, put } = rig();
  put(1, [body(1, 0, 0, 10, Math.PI - 0.1)]);
  put(2, [body(1, 0, 0, 10, -Math.PI + 0.1)]);
  const out = {};
  presentedFromTable(reader, 1.5 * DT, 1, 10, out);
  assert.ok(Math.abs(Math.abs(out.rot) - Math.PI) < 1e-6);
});
