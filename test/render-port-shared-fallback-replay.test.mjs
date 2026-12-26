// A1 exit fixture: replay identical simulated ticks through shared-memory and plain-ArrayBuffer
// transports and compare every ordered result. Shared memory and fallback must agree exactly.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createRenderTable, createRenderTableWriter, createRenderTableReader,
  RENDER_ROW, RENDER_ROW_STRIDE,
} from '../src/core/renderTable.js';
import { createSimEventRing } from '../src/core/simEventRing.js';

const DT = 1 / 60;

function ship(id, tick) {
  return {
    id, type: 'ship', alive: true,
    pos: { x: id * 10 + tick * 0.5, y: 0, z: -id * 4 - tick * 0.25 },
    vel: { x: 1, y: 0, z: -2 }, rot: tick * 0.01 + id, bank: 0.1, pitch: 0,
    angVel: 0.2, hull: 100 - tick, hullMax: 100, shield: 40, shieldMax: 60,
    team: id === 1 ? 0 : 2, flags: { boosting: tick % 4 === 0, docked: false },
    occupantGeneration: id * 10, data: null,
  };
}

function replay(shared) {
  const table = createRenderTable({ capacity: 8, shared });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const ring = createSimEventRing({ capacity: 4096, shared });
  const outputs = [];
  const events = [];
  const bodies = new Map([[1, ship(1, 0)], [2, ship(2, 0)], [3, ship(3, 0)]]);
  for (let tick = 1; tick <= 24; tick++) {
    if (tick === 6) bodies.set(4, ship(4, tick));
    if (tick === 10) bodies.get(2).occupantGeneration = 200; // recycled occupant
    if (tick === 14) bodies.delete(3);
    for (const body of bodies.values()) {
      body.pos.x += 0.25;
      body.pos.z -= 0.125;
      body.hull = Math.max(0, body.hull - 1);
    }
    const state = {
      tick, simTime: tick * DT, playerId: 1, entities: bodies,
      input: { moveZ: tick % 3 === 0 ? 0.75 : 0 },
    };
    const written = writer.writeTick(state, tick, state.simTime, 0);
    ring.producer.writeBusEvent('replay:tick', tick, { tick, bodies: bodies.size, moveZ: state.input.moveZ });
    if (tick % 5 === 0) ring.producer.writeEvent('physics:impact', tick, {
      tick, aId: 1, bId: 2, impulse: tick * 3.5, pos: { x: tick, z: -tick },
    });
    events.push(...ring.consumer.drainAll());
    const latest = reader.latest({});
    const slot = latest.slot;
    const pair = reader.bracket((tick - 0.25) * DT, {});
    outputs.push({
      tick, written, advanced: latest.advanced, torn: latest.torn,
      valid: !!slot?.valid, slotTick: slot?.tick ?? null, rowCount: slot?.rowCount ?? 0,
      rows: slot?.valid ? Array.from(slot.rows.subarray(0, slot.rowCount * RENDER_ROW_STRIDE)) : [],
      playerRow: slot?.valid ? reader.rowOf(slot, 1, 10) : -1,
      recycledRow: slot?.valid ? reader.rowOf(slot, 2, 200) : -1,
      staleRow: slot?.valid ? reader.rowOf(slot, 2, 20) : -1,
      throttle: slot?.valid && reader.rowOf(slot, 1, 10) >= 0
        ? slot.rows[reader.rowOf(slot, 1, 10) * RENDER_ROW_STRIDE + RENDER_ROW.THROTTLE] : null,
      bracketA: pair.slotA?.tick ?? null, bracketB: pair.slotB?.tick ?? null, alpha: pair.alpha,
    });
  }
  return {
    sharedBuffer: table.buffer instanceof SharedArrayBuffer,
    sharedRing: ring.buffer instanceof SharedArrayBuffer,
    bufferBytes: table.buffer.byteLength,
    ringBytes: ring.buffer.byteLength,
    writerStats: writer.getStats(),
    readerStats: reader.getStats(),
    outputs,
    events: events.map(({ seq, kind, type, tick, payload }) => ({ seq, kind, type, tick, payload })),
  };
}

test('shared memory and plain-ArrayBuffer transports replay identical ordered results', () => {
  const shared = replay(true);
  const fallback = replay(false);
  assert.equal(shared.sharedBuffer, true);
  assert.equal(shared.sharedRing, true);
  assert.equal(fallback.sharedBuffer, false);
  assert.equal(fallback.sharedRing, false);
  assert.deepEqual(fallback.outputs, shared.outputs, 'every tick, row, occupant and throttle row matches');
  assert.deepEqual(fallback.events, shared.events, 'ordered events and payloads match');
  assert.equal(fallback.writerStats.writes, shared.writerStats.writes);
  assert.equal(fallback.writerStats.published, shared.writerStats.published);
  assert.equal(shared.bufferBytes, fallback.bufferBytes);
  assert.equal(shared.ringBytes, fallback.ringBytes);
  assert.ok(shared.outputs.some(row => row.tick === 10 && row.recycledRow >= 0 && row.staleRow === -1),
    'recycled occupant lifecycle was exercised');
  assert.ok(shared.outputs.some(row => row.tick === 14 && row.rowCount === 3),
    'despawn lifecycle was exercised');
  assert.ok(shared.outputs.every(row => row.torn === false && row.valid),
    'no torn or invalid snapshot in either replay');
});
