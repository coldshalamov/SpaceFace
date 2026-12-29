// Track A step A1: the shared render table (latest wins, 8 tick slots, seqlock, no ACK).
import assert from 'node:assert/strict';
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import {
  applyRenderVitals,
  RENDER_FLAG,
  RENDER_ROW,
  RENDER_ROW_STRIDE,
  RENDER_TABLE_SLOTS,
  RENDER_HEADER_BYTES,
  createRenderTable,
  createRenderTableReader,
  createRenderTableWriter,
  poseSpanAlpha,
  resolveExtrapolationAlpha,
} from '../src/core/renderTable.js';
import { getRenderActivityFrame, registerActivityPresentationMirror } from '../src/core/worldActivityManager.js';
import { entityNeedsExactAudio } from '../src/audio/audioActiveSet.js';
import { readDying } from '../src/combat/lifecycle.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const TABLE_URL = pathToFileURL(resolve(HERE, '../src/core/renderTable.js')).href;
const DT = 1 / 60;

function ship(id, x, z, extra = {}) {
  return {
    id, type: 'ship', alive: true,
    pos: { x, y: 0, z }, vel: { x: 1, y: 0, z: -2 },
    rot: 0.5, bank: 0.1, pitch: -0.05, angVel: 0.25,
    hull: 50, hullMax: 100, shield: 30, shieldMax: 40, team: 2,
    flags: { boosting: false, docked: false },
    occupantGeneration: id * 10,
    data: null,
    ...extra,
  };
}

function makeState(bodies, tick = 0) {
  const entities = new Map();
  for (const b of bodies) entities.set(b.id, b);
  return { entities, tick, simTime: tick * DT, playerId: bodies[0]?.id ?? null };
}

function advance(state, writer, ticks = 1, move = 1) {
  for (let k = 0; k < ticks; k++) {
    state.tick += 1;
    state.simTime = state.tick * DT;
    for (const e of state.entities.values()) e.pos.x += move;
    writer.writeTick(state, state.tick, state.simTime, state.tick * 16.7);
  }
}

const rowField = (slot, row, field) => slot.rows[row * RENDER_ROW_STRIDE + field];

test('a detached frame uses the local camera and worker sound pins, even between ticks', () => {
  const table = createRenderTable({ capacity: 8, shared: false });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const bodies = [ship(1, 0, 0, { isPlayer: true }), ship(2, 200, 0), ship(3, 8000, 0)];
  const sim = makeState(bodies);
  const mirror = makeState(structuredClone(bodies));
  mirror.entityList = [...mirror.entities.values()];
  mirror.camera = { zoom: 44, tilt: 60 };
  registerActivityPresentationMirror(mirror.entities);
  const remote = mirror.entities.get(3);
  function publish(pinned) {
    for (const e of bodies) e.activity = { pinnedExact: e.id === 3 && pinned };
    advance(sim, writer, 1, 0);
    const { rows, rowCount: count } = reader.latest({}).slot;
    assert.equal(count, 3);
    for (let i = 0; i < count; i++) {
      const offset = i * RENDER_ROW_STRIDE;
      assert.ok(applyRenderVitals(mirror.entities.get(rows[offset]), rows, offset));
    }
    return getRenderActivityFrame(mirror);
  }
  const frame = publish(true);
  assert.equal(frame.renderGlassIds.has(2), false);
  assert.ok(entityNeedsExactAudio(remote));
  mirror.camera.zoom = 144;
  assert.ok(getRenderActivityFrame(mirror).renderGlassIds.has(2));
  assert.equal(mirror.activityRuntime, undefined, 'no physics or AI owner on the detached frame');
  frame.renderRunwayIds.add(3);
  assert.equal(publish(false).renderRunwayIds.has(3), false);
  assert.equal(entityNeedsExactAudio(remote), false);
});

for (const shared of [false, true]) {
  test(`round trip writes every render field (${shared ? 'shared' : 'plain'} buffer)`, () => {
    const table = createRenderTable({ capacity: 16, shared });
    const writer = createRenderTableWriter(table);
    const reader = createRenderTableReader(table);
    assert.equal(reader.latest({}).slot, null, 'empty table has no newest slot');

    const player = ship(1, 10, 20, {
      flags: { boosting: true, docked: false },
      _flightFrame: { throttle: 0.75, acceleration: { x: 0, z: 0 } },
      scale: 1.5,
    });
    const docked = ship(2, -5, 4, { flags: { boosting: false, docked: true }, physicsSleeping: true });
    const tumbling = ship(3, 0, 0, {
      quat: { x: 0.1, y: 0.2, z: 0.3, w: 0.927 },
      data: { cloak: { active: true, radius: 300 } },
      _flightFrame: { commandedThrottle: 0.4, actuators: { reverse: 0.6 } },
    });
    const state = makeState([player, docked, tumbling], 5);
    state.massline2 = { cloak: { active: false } };
    state.flightRuntime = { telemetry: { actuators: { reverse: 0.2 } } };
    writer.writeTick(state, 5, 5 * DT, 1220, null, { rate: 0.88 });

    const out = reader.latest({});
    assert.equal(out.advanced, true);
    const slot = out.slot;
    assert.equal(slot.tick, 5);
    assert.equal(slot.simTime, 5 * DT);
    assert.equal(slot.rate, 0.88);
    assert.equal(slot.deadlineMs, 1220);
    assert.equal(slot.rowCount, 3);
    // Dense, in Map insertion order.
    assert.deepEqual([0, 1, 2].map((r) => rowField(slot, r, RENDER_ROW.ID)), [1, 2, 3]);

    const r0 = reader.rowOf(slot, 1, 10);
    assert.equal(r0, 0);
    assert.equal(rowField(slot, r0, RENDER_ROW.GENERATION), 10);
    assert.equal(rowField(slot, r0, RENDER_ROW.X), 10);
    assert.equal(rowField(slot, r0, RENDER_ROW.Z), 20);
    assert.equal(rowField(slot, r0, RENDER_ROW.ROT), 0.5);
    assert.equal(rowField(slot, r0, RENDER_ROW.BANK), 0.1);
    assert.equal(rowField(slot, r0, RENDER_ROW.PITCH), -0.05);
    assert.equal(rowField(slot, r0, RENDER_ROW.SCALE), 1.5);
    assert.equal(rowField(slot, r0, RENDER_ROW.VX), 1);
    assert.equal(rowField(slot, r0, RENDER_ROW.VZ), -2);
    assert.equal(rowField(slot, r0, RENDER_ROW.ANG), 0.25);
    assert.equal(rowField(slot, r0, RENDER_ROW.HULL), 0.5);
    assert.equal(rowField(slot, r0, RENDER_ROW.SHIELD), 0.75);
    assert.equal(rowField(slot, r0, RENDER_ROW.THROTTLE), 0.75);
    assert.equal(rowField(slot, r0, RENDER_ROW.BOOST), 1);
    assert.equal(rowField(slot, r0, RENDER_ROW.REVERSE), 0.2, 'player reverse reads the runtime telemetry');
    assert.equal(rowField(slot, r0, RENDER_ROW.TEAM), 2);
    assert.equal(rowField(slot, r0, RENDER_ROW.FLAGS), RENDER_FLAG.ALIVE);
    // Yaw-only body: quaternion zeros (pose table v6 convention).
    for (const f of [RENDER_ROW.QX, RENDER_ROW.QY, RENDER_ROW.QZ, RENDER_ROW.QW]) assert.equal(rowField(slot, r0, f), 0);

    const r1 = reader.rowOf(slot, 2, 20);
    assert.equal(rowField(slot, r1, RENDER_ROW.FLAGS), RENDER_FLAG.ALIVE | RENDER_FLAG.DOCKED | RENDER_FLAG.SLEEPING);
    assert.equal(rowField(slot, r1, RENDER_ROW.SCALE), 1);

    const r2 = reader.rowOf(slot, 3, 30);
    assert.equal(rowField(slot, r2, RENDER_ROW.FLAGS),
      RENDER_FLAG.ALIVE | RENDER_FLAG.CLOAKED | RENDER_FLAG.FREE_ATTITUDE);
    assert.deepEqual([RENDER_ROW.QX, RENDER_ROW.QY, RENDER_ROW.QZ, RENDER_ROW.QW].map((f) => rowField(slot, r2, f)),
      [0.1, 0.2, 0.3, 0.927]);
    assert.equal(rowField(slot, r2, RENDER_ROW.THROTTLE), 0.4);
    assert.equal(rowField(slot, r2, RENDER_ROW.REVERSE), 0.6);

    // Reading again without a new tick does not advance and copies nothing.
    const copies = reader.getStats().copies;
    assert.equal(reader.latest({}).advanced, false);
    assert.equal(reader.getStats().copies, copies);
  });
}

test('writer never mutates sim state', () => {
  const table = createRenderTable({ capacity: 8, shared: false });
  const writer = createRenderTableWriter(table);
  const body = ship(4, 1, 2);
  delete body.data;
  const state = makeState([body], 1);
  const before = JSON.stringify([...state.entities.values()]) + JSON.stringify(Object.keys(state));
  writer.writeTick(state, 1, DT, 0);
  assert.equal(JSON.stringify([...state.entities.values()]) + JSON.stringify(Object.keys(state)), before);
  assert.equal('data' in body, false);
});

test('8-slot ring wraps: the bracket uses the newest four settled ticks', () => {
  const table = createRenderTable({ capacity: 8, shared: false });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const state = makeState([ship(1, 0, 0), ship(2, 100, 0)], 0);
  advance(state, writer, 20);
  const latest = reader.latest({}).slot;
  assert.equal(latest.tick, 20);
  assert.equal(rowField(latest, reader.rowOf(latest, 1), RENDER_ROW.X), 20);

  const b = reader.bracket(17.25 * DT, {});
  assert.equal(b.slotA.tick, 17);
  assert.equal(b.slotB.tick, 18);
  assert.ok(Math.abs(b.alpha - 0.25) < 1e-9);
  assert.equal(b.extraS, 0);
  // Ticks 17..20 form the same history window as a transfer.
  const early = reader.bracket(10 * DT, {});
  assert.equal(early.slotA.tick, 17);
  assert.equal(early.slotB.tick, 18);
  assert.equal(early.alpha, 0, 'before the oldest readable tick the alpha clamps to 0');
  // Past newest: unclamped, with extraS for the per-row extrapolation bound.
  const late = reader.bracket(21.5 * DT, {});
  assert.equal(late.slotA.tick, 19);
  assert.equal(late.slotB.tick, 20);
  assert.ok(Math.abs(late.alpha - 2.5) < 1e-9);
  assert.ok(Math.abs(late.extraS - 1.5 * DT) < 1e-12);
  // Copies are cached by publish: one new tick costs one copy.
  const copies = reader.getStats().copies;
  advance(state, writer, 1);
  reader.bracket(20.5 * DT, {});
  assert.equal(reader.getStats().copies, copies + 1);
});

test('one readable tick brackets with itself', () => {
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const state = makeState([ship(1, 0, 0)], 0);
  advance(state, writer, 1);
  const b = reader.bracket(5, {});
  assert.equal(b.slotA, b.slotB);
  assert.equal(b.alpha, 1);
  assert.equal(b.spanS, 0);
});

test('bracket alpha equals the fixed-step span fraction for the same ticks', () => {
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const state = makeState([ship(1, 0, 0)], 0);
  advance(state, writer, 6);
  // Spans of 1 and of k ticks (a long frame completes several steps).
  for (const back of [1, 2, 3]) {
    const latest = { simTime: 6 * DT };
    const previous = { simTime: (6 - back) * DT };
    // acc = 0 lands exactly on the older tick, where either neighbouring pair draws the same pose.
    for (let i = 1; i <= 16; i++) {
      const acc = (i / 16) * DT;
      const renderTime = latest.simTime + acc - DT;
      const fence = 1 - (DT - acc) / (back * DT);
      assert.ok(Math.abs(poseSpanAlpha(latest, previous, acc, DT, 1) - fence) < 1e-12);
      if (back === 1) {
        const b = reader.bracket(renderTime, {});
        assert.equal(b.slotB.tick, 6);
        assert.equal(b.slotA.tick, 5);
        assert.ok(Math.abs(Math.min(1, b.alpha) - fence) < 1e-12, `acc=${acc}: ${b.alpha} vs ${fence}`);
      }
    }
  }
});

test('teleports and degenerate spans cannot blend against invalid history', () => {
  assert.equal(resolveExtrapolationAlpha(0.5, 1, 2, 42, 2, DT), 1);
  assert.equal(resolveExtrapolationAlpha(0.5, 1, 2, 42, 2, DT * 2), 0.5);
  for (const simTime of [1, 2, NaN]) {
    assert.equal(poseSpanAlpha({ simTime: 1 }, { simTime }, DT, DT, 0.5), 0.5);
  }
});

test('a torn read (writer lapped the copy) is retried and returns the newer tick', () => {
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table);
  const state = makeState([ship(1, 0, 0)], 0);
  let lap = true;
  const reader = createRenderTableReader(table, {
    afterCopy() {
      // While the reader holds its copy, the writer runs a full lap of the ring over it.
      if (lap) { lap = false; advance(state, writer, RENDER_TABLE_SLOTS); }
    },
  });
  advance(state, writer, 3);
  const out = reader.latest({});
  assert.equal(reader.getStats().retries, 1);
  assert.equal(out.torn, false);
  assert.equal(out.slot.tick, 3 + RENDER_TABLE_SLOTS);
  assert.equal(rowField(out.slot, 0, RENDER_ROW.X), 3 + RENDER_TABLE_SLOTS);
});

test('a reader lapped on every attempt keeps its previous copy and counts the skip', () => {
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table);
  const state = makeState([ship(1, 0, 0)], 0);
  let hammer = false;
  const reader = createRenderTableReader(table, {
    afterCopy() { if (hammer) advance(state, writer, RENDER_TABLE_SLOTS); },
  });
  advance(state, writer, 2);
  const first = reader.latest({}).slot;
  assert.equal(first.tick, 2);
  const kept = { tick: first.tick, x: rowField(first, 0, RENDER_ROW.X) };
  advance(state, writer, 1);
  hammer = true;
  const out = reader.latest({});
  hammer = false;
  assert.equal(out.torn, true);
  assert.equal(out.advanced, false);
  assert.equal(reader.getStats().tornSkips, 1);
  assert.equal(out.slot.tick, kept.tick);
  assert.equal(rowField(out.slot, 0, RENDER_ROW.X), kept.x);
  // Bracket fallback behaves the same way.
  const b0 = reader.bracket(state.simTime, {});
  assert.equal(b0.torn, false);
  advance(state, writer, 1); // the next bracket needs a fresh copy, which the writer laps
  hammer = true;
  const b1 = reader.bracket(state.simTime, {});
  hammer = false;
  assert.equal(b1.torn, true);
  assert.equal(b1.slotB.publish, b0.slotB.publish);
});

test('a write in progress (odd seq) never blocks the reader nor exposes its slot', () => {
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const state = makeState([ship(1, 0, 0)], 0);
  advance(state, writer, 10);
  const header = new Int32Array(table.buffer, 0, 8);
  const seq = header[4];
  header[4] = seq + 1; // the writer died mid-write
  const out = reader.latest({});
  assert.equal(out.slot.tick, 10);
  const early = reader.bracket(0, {});
  assert.equal(early.slotA.tick, 7, 'four settled ticks remain readable during a write');
  header[4] = seq;
});

test('a body whose life changed is rejected by generation; 0 means unstamped', () => {
  const table = createRenderTable({ capacity: 8, shared: false });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const fixture = ship(7, 0, 0);
  delete fixture.occupantGeneration;
  const state = makeState([ship(1, 0, 0), fixture], 0);
  advance(state, writer, 1);
  let slot = reader.latest({}).slot;
  assert.equal(reader.rowOf(slot, 1, 10), 0);
  assert.equal(reader.rowOf(slot, 1, 11), -1, 'a different life of id 1');
  assert.equal(reader.rowOf(slot, 1), 0, 'no generation = id only');
  assert.equal(reader.rowOf(slot, 7, 0), 1);
  assert.equal(reader.rowOf(slot, 7, 5), -1, 'an unstamped row cannot prove a stamped life');
  assert.equal(reader.rowOf(slot, 99), -1);
  // The id is recycled into a new life: the old generation now misses.
  state.entities.get(1).occupantGeneration = 12;
  advance(state, writer, 1);
  slot = reader.latest({}).slot;
  assert.equal(reader.rowOf(slot, 1, 10), -1);
  assert.equal(reader.rowOf(slot, 1, 12), 0);
});

test('the id->row index is rebuilt only when membership changes', () => {
  const table = createRenderTable({ capacity: 8, shared: false });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const state = makeState([ship(1, 0, 0), ship(2, 0, 0)], 0);
  for (let k = 0; k < 5; k++) {
    advance(state, writer, 1);
    const slot = reader.latest({}).slot;
    assert.equal(reader.rowOf(slot, 2), 1);
  }
  assert.equal(reader.getStats().indexBuilds, 1);
  state.entities.set(3, ship(3, 0, 0));
  advance(state, writer, 1);
  let slot = reader.latest({}).slot;
  assert.equal(reader.rowOf(slot, 3), 2);
  assert.equal(reader.getStats().indexBuilds, 2);
  state.entities.delete(1);
  advance(state, writer, 1);
  slot = reader.latest({}).slot;
  assert.equal(reader.rowOf(slot, 1), -1);
  assert.equal(reader.rowOf(slot, 2), 0);
  assert.equal(reader.getStats().indexBuilds, 3);
});

test('a new writer on an existing table (worker restart) starts a new epoch; rowOf finds every body', () => {
  const table = createRenderTable({ capacity: 8, shared: false });
  const reader = createRenderTableReader(table);
  const first = createRenderTableWriter(table);
  const state1 = makeState([ship(1, 0, 0), ship(2, 0, 0), ship(3, 0, 0)], 0);
  advance(state1, first, 3);
  const before = reader.latest({});
  for (const [id, row] of [[1, 0], [2, 1], [3, 2]]) assert.equal(reader.rowOf(before.slot, id), row);
  // The worker restarts: a fresh writer binds the same table (no reset()) and its clock restarts.
  const second = createRenderTableWriter(table);
  const state2 = makeState([ship(3, 5, 0), ship(4, 6, 0)], 0);
  advance(state2, second, 1);
  const after = reader.latest({});
  assert.notEqual(after.epoch, before.epoch, 'the new writer publishes under a new epoch');
  assert.equal(after.slot.tick, 1);
  assert.equal(after.slot.rowCount, 2);
  assert.equal(reader.rowOf(after.slot, 3), 0);
  assert.equal(reader.rowOf(after.slot, 4), 1);
  assert.equal(reader.rowOf(after.slot, 1), -1, 'the old roster is gone');
  assert.equal(second.getStats().epoch, after.epoch);
  // The bracket never spans the two writers.
  const b = reader.bracket(0, {});
  assert.equal(b.slotA, b.slotB);
  assert.equal(b.slotB.tick, 1);
  // A writer bound to a fresh table keeps epoch 1 (nothing to separate from).
  const fresh = createRenderTable({ capacity: 4, shared: false });
  const w = createRenderTableWriter(fresh);
  advance(makeState([ship(1, 0, 0)], 0), w, 1);
  assert.equal(createRenderTableReader(fresh).latest({}).epoch, 1);
});

test('a shared index whose roster key was reused is repaired from the copy, never a false miss', () => {
  const capacity = 8;
  const table = createRenderTable({ capacity, shared: false });
  const reader = createRenderTableReader(table);
  const writer = createRenderTableWriter(table);
  const state = makeState([1, 2, 3, 4].map((id) => ship(id, id, 0)), 0);
  advance(state, writer, 1, 0);
  const s1 = reader.latest({}).slot;
  assert.equal(reader.rowOf(s1, 3), 2);
  // Forge a key collision: same epoch and membership stamp, same row count, same first and last
  // ids, middle rows swapped (what a second writer reusing the key would publish).
  const swapped = makeState([1, 3, 2, 4].map((id) => ship(id, id, 0)), 1);
  advance(swapped, writer, 1, 0);
  const slots = new Float64Array(table.buffer, RENDER_HEADER_BYTES);
  const stride = slots.length / RENDER_TABLE_SLOTS;
  const base = (2 % RENDER_TABLE_SLOTS) * stride; // publish 2
  slots[base + 5] = s1.epoch;
  slots[base + 6] = s1.membership;
  const s2 = reader.latest({}).slot;
  assert.equal(s2.membership, s1.membership);
  assert.equal(reader.rowOf(s2, 3), 1, 'stale shared row repaired');
  assert.equal(reader.rowOf(s2, 2), 2);
  assert.equal(reader.rowOf(s2, 1), 0);
  assert.equal(reader.rowOf(s2, 4), 3);
  assert.equal(reader.getStats().indexRepairs, 1, 'repaired once per copy');
  assert.equal(reader.rowOf(s2, 99), -1, 'a real miss stays a miss');
  assert.equal(reader.getStats().indexRepairs, 1);
});

test('the kept result survives a lap that lands on its own ring slot (8k ticks newer)', () => {
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table);
  const state = makeState([ship(1, 0, 0)], 0);
  let hammer = false;
  const reader = createRenderTableReader(table, {
    afterCopy() { if (hammer) advance(state, writer, RENDER_TABLE_SLOTS); },
  });
  advance(state, writer, 2);
  const first = reader.latest({}).slot;
  assert.equal(first.tick, 2);
  const kept = { tick: first.tick, publish: first.publish, x: rowField(first, 0, RENDER_ROW.X) };
  // Exactly one lap: the newest publish now sits in the kept copy's ring slot, and every retry
  // lands there again.
  advance(state, writer, RENDER_TABLE_SLOTS);
  hammer = true;
  const out = reader.latest({});
  hammer = false;
  assert.equal(out.torn, true);
  assert.equal(out.advanced, false);
  assert.ok(out.slot, 'the previous result is kept, not dropped to null');
  assert.equal(out.slot.tick, kept.tick);
  assert.equal(out.slot.publish, kept.publish);
  assert.equal(rowField(out.slot, 0, RENDER_ROW.X), kept.x);
  assert.equal(reader.rowOf(out.slot, 1), 0);
  // Recovers on the next quiet read.
  const fresh = reader.latest({});
  assert.equal(fresh.torn, false);
  assert.equal(fresh.slot.tick, state.tick);

  // Same for the bracket: both held copies survive a same-slot lap.
  const b0 = reader.bracket(state.simTime - 0.5 * DT, {});
  assert.equal(b0.torn, false);
  const keptA = { publish: b0.slotA.publish, tick: b0.slotA.tick, x: rowField(b0.slotA, 0, RENDER_ROW.X) };
  const keptB = { publish: b0.slotB.publish, tick: b0.slotB.tick, x: rowField(b0.slotB, 0, RENDER_ROW.X) };
  advance(state, writer, RENDER_TABLE_SLOTS);
  hammer = true;
  const b1 = reader.bracket(state.simTime - 0.5 * DT, {});
  hammer = false;
  assert.equal(b1.torn, true);
  assert.ok(b1.slotA && b1.slotB, 'the previous bracket is kept, not dropped to null');
  assert.deepEqual(
    { publish: b1.slotA.publish, tick: b1.slotA.tick, x: rowField(b1.slotA, 0, RENDER_ROW.X) }, keptA);
  assert.deepEqual(
    { publish: b1.slotB.publish, tick: b1.slotB.tick, x: rowField(b1.slotB, 0, RENDER_ROW.X) }, keptB);
  // Held copies are recycled once released: the reader does not grow without bound.
  for (let k = 0; k < 20; k++) {
    advance(state, writer, 1);
    assert.equal(reader.bracket(state.simTime - 0.5 * DT, {}).torn, false);
    assert.equal(reader.latest({}).torn, false);
  }
});

test('first-tick overflow withholds the partial roster and resumes at the first complete frame', () => {
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const state = makeState([1, 2, 3, 4, 5, 6].map((id) => ship(id, id, 0)), 0);
  advance(state, writer, 1, 0);
  const out = reader.latest({});
  assert.equal(out.slot, null);
  assert.equal(out.advanced, false);
  assert.equal(out.rowsOverflowed, 2);
  const stats = writer.getStats();
  assert.equal(stats.overflowTicks, 1);
  assert.equal(stats.overflowRows, 2);
  advance(state, writer, 1, 0);
  assert.equal(reader.latest({}).rowsOverflowed, 4, 'cumulative');
  assert.equal(writer.getStats().overflowHeld, 2);
  state.entities.delete(5);
  state.entities.delete(6);
  advance(state, writer, 1, 0);
  const complete = reader.latest({});
  assert.equal(complete.advanced, true);
  assert.equal(complete.slot.tick, state.tick);
  assert.equal(complete.slot.rowCount, 4);
  assert.equal(reader.rowOf(complete.slot, 4), 3);
  assert.equal(complete.rowsOverflowed, 4);
});

test('a run reset starts a new epoch and the bracket never spans it', () => {
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const state = makeState([ship(1, 0, 0)], 0);
  advance(state, writer, 5);
  const e1 = reader.latest({}).epoch;
  writer.reset();
  state.tick = 1000; state.simTime = 1000 * DT;
  writer.writeTick(state, state.tick, state.simTime, 0);
  const b = reader.bracket(999 * DT, {});
  assert.notEqual(b.epoch, e1);
  assert.equal(b.slotA, b.slotB);
  assert.equal(b.slotB.tick, 1000);
  // A tick that runs backwards (a reload) also bumps the epoch.
  const e2 = b.epoch;
  state.tick = 3; state.simTime = 3 * DT;
  writer.writeTick(state, state.tick, state.simTime, 0);
  assert.notEqual(reader.latest({}).epoch, e2);
});

test('a write that throws never publishes its slot; the reader keeps the last good tick', () => {
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const state = makeState([ship(1, 0, 0)], 0);
  advance(state, writer, 3);
  const bad = ship(2, 0, 0);
  Object.defineProperty(bad, 'pos', { get() { throw new Error('boom'); } });
  state.entities.set(2, bad);
  state.tick = 4;
  writer.writeTick(state, 4, 4 * DT, 0);
  assert.equal(writer.getStats().writeErrors, 1);
  const out = reader.latest({});
  assert.equal(out.slot.tick, 3, 'the publish that threw is skipped');
  assert.equal(reader.bracket(10, {}).slotB.tick, 3);
  state.entities.delete(2);
  advance(state, writer, 1);
  assert.equal(reader.latest({}).slot.tick, 5);
});

test('default dying flag agrees with combat/lifecycle readDying', () => {
  const table = createRenderTable({ capacity: 8, shared: false });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const wreck = (id, data) => ({ ...ship(id, 0, 0), type: 'wreck', data });
  const bodies = [
    wreck(1, { killedAt: 5, markerId: 'm1' }),
    wreck(2, { killedAt: 5, markerId: 'm2' }),
    wreck(3, { killedAt: 9 }),
    wreck(4, { killedAt: 5 }),
    ship(5, 0, 0),
    wreck(6, { killedAt: 5 }),
  ];
  const state = makeState(bodies, 0);
  state.dyingHullRuntime = {
    byWreckId: {
      1: { killedAt: 5, markerId: 'm1', ruptureAt: 10 },
      2: { killedAt: 5, markerId: 'other', ruptureAt: 10 },
      3: { killedAt: 5, ruptureAt: 10 },
      4: { killedAt: 5, ruptured: true, ruptureAt: 10 },
      5: { killedAt: undefined, ruptureAt: 10 },
      6: { killedAt: 5, ruptureAt: 0 },
    },
  };
  writer.writeTick(state, 1, DT, 0);
  const slot = reader.latest({}).slot;
  assert.ok(readDying(state, bodies[0]) != null, 'fixture covers a dying wreck');
  for (const b of bodies) {
    const flagged = (rowField(slot, reader.rowOf(slot, b.id), RENDER_ROW.FLAGS) & RENDER_FLAG.DYING) !== 0;
    assert.equal(flagged, readDying(state, b) != null, `body ${b.id}`);
  }
});

test('player pilot forward command publishes in the throttle row', () => {
  const table = createRenderTable({ capacity: 8, shared: false });
  const writer = createRenderTableWriter(table);
  const reader = createRenderTableReader(table);
  const player = ship(1, 0, 0, { isPlayer: true });
  const npc = ship(2, 40, 0, {});
  const state = makeState([player, npc], 1);
  state.input = { moveZ: 2 };
  writer.writeTick(state, 1, DT, 0);
  let slot = reader.latest({}).slot;
  assert.equal(rowField(slot, reader.rowOf(slot, 1, 10), RENDER_ROW.THROTTLE), 1.15, 'clamped player command');
  assert.equal(rowField(slot, reader.rowOf(slot, 2, 20), RENDER_ROW.THROTTLE), 0, 'npc ignores pilot input');
  state.input.moveZ = 0.65;
  player._flightFrame = { throttle: 0.9 };
  state.tick = 2; state.simTime = 2 * DT;
  writer.writeTick(state, 2, state.simTime, 0);
  slot = reader.latest({}).slot;
  assert.equal(rowField(slot, reader.rowOf(slot, 1, 10), RENDER_ROW.THROTTLE), 0.9);
  player._flightFrame = null;
  state.tick = 3; state.simTime = 3 * DT; state.input.moveZ = -1;
  writer.writeTick(state, 3, state.simTime, 0);
  slot = reader.latest({}).slot;
  assert.equal(rowField(slot, reader.rowOf(slot, 1, 10), RENDER_ROW.THROTTLE), 0);
  state.tick = 4; state.simTime = 4 * DT; state.input = undefined;
  writer.writeTick(state, 4, state.simTime, 0);
  slot = reader.latest({}).slot;
  assert.equal(rowField(slot, reader.rowOf(slot, 1, 10), RENDER_ROW.THROTTLE), 0, 'missing input is safe');
});

test('a berth clears every drive column even before the first native command', () => {
  const table = createRenderTable({ capacity: 2, shared: false });
  const writer = createRenderTableWriter(table), reader = createRenderTableReader(table);
  const pilot = ship(1, 0, 0, { isPlayer: true, flags: { docked: true, boosting: true },
    _flightFrame: { commandedThrottle: 0.7 } });
  const state = makeState([pilot]);
  state.input = { moveZ: 1 };
  state.flightRuntime = { telemetry: { actuators: { reverse: 22 } } };
  const drive = () => {
    advance(state, writer, 1, 0);
    const { throttle, boost, reverse } = reader.readVitals(reader.latest().slot, 1, 10);
    return [throttle, boost, reverse];
  };
  assert.deepEqual(drive(), [0, 0, 0]);
  pilot.flags.docked = false;
  assert.deepEqual(drive(), [1, 1, 22]);
  pilot.flags.boosting = false;
  pilot._flightFrame.commandedThrottle = 0;
  state.input.brake = true;
  assert.deepEqual(drive(), [0, 0, 22], 'the held stick cannot override the helm brake');
  state.input = { moveZ: 1, blocked: true };
  assert.deepEqual(drive(), [0, 0, 22], 'blocked input cannot fire a plume');
  pilot._nozzleControl = { life: 10, tick: state.tick + 1, reverse: 0 };
  assert.deepEqual(drive(), [0, 0, 0], 'a consumed zero wins over fallback telemetry');
  pilot._nozzleControl.reverse = 37;
  assert.deepEqual(drive(), [0, 0, 0], 'a stale command does not revive old thrust');
  pilot._nozzleControl.tick = state.tick + 1;
  pilot._nozzleControl.life = 9;
  assert.deepEqual(drive(), [0, 0, 0], 'the prior occupant cannot light the current hull');
});

test('cross-thread: a validated read never mixes ticks (worker writer hammering the ring)', async () => {
  const table = createRenderTable({ capacity: 64, shared: true });
  assert.equal(table.shared, true, 'node exposes SharedArrayBuffer');
  const workerSource = `
    const { workerData, parentPort } = require('node:worker_threads');
    (async () => {
      const { createRenderTableWriter } = await import(workerData.url);
      const writer = createRenderTableWriter({ buffer: workerData.buffer });
      const entities = new Map();
      for (let i = 1; i <= 48; i++) {
        entities.set(i, { id: i, alive: true, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, flags: {} });
      }
      const state = { entities, tick: 0, simTime: 0, playerId: 1 };
      const stop = new Int32Array(workerData.stop);
      let tick = 0;
      while (Atomics.load(stop, 0) === 0) {
        tick++;
        for (const e of entities.values()) { e.pos.x = tick; e.pos.z = -tick; e.rot = tick; }
        state.tick = tick; state.simTime = tick / 60;
        writer.writeTick(state, tick, tick / 60, 0);
      }
      parentPort.postMessage(tick);
    })();
  `;
  const stop = new SharedArrayBuffer(4);
  const worker = new Worker(workerSource, { eval: true, workerData: { url: TABLE_URL, buffer: table.buffer, stop } });
  const done = new Promise((res, rej) => { worker.once('message', res); worker.once('error', rej); });
  const reader = createRenderTableReader(table);
  // The window starts once the worker is up and writing (a slow boot must not starve it).
  const bootDeadline = Date.now() + 10000;
  while (reader.peekPublish() === 0 && Date.now() < bootDeadline) await new Promise((r) => setTimeout(r, 5));
  assert.ok(reader.peekPublish() > 0, 'worker started writing');
  const check = (slot) => {
    for (let r = 0; r < slot.rowCount; r++) {
      const o = r * RENDER_ROW_STRIDE;
      if (slot.rows[o + RENDER_ROW.X] !== slot.tick || slot.rows[o + RENDER_ROW.Z] !== -slot.tick
        || slot.rows[o + RENDER_ROW.ROT] !== slot.tick) return false;
    }
    return true;
  };
  const until = Date.now() + 400;
  let reads = 0;
  let mixed = 0;
  let lastTick = -1;
  let backwards = 0;
  const scratch = {};
  while (Date.now() < until) {
    const out = reader.latest(scratch);
    if (out.slot && !out.torn) {
      reads++;
      if (!check(out.slot)) mixed++;
      if (out.slot.tick < lastTick) backwards++;
      lastTick = out.slot.tick;
    }
    const b = reader.bracket(Math.max(0, lastTick - 2.5) / 60, {});
    if (b.slotA && !b.torn) {
      if (!check(b.slotA) || !check(b.slotB)) mixed++;
      if (b.slotA !== b.slotB) assert.ok(b.slotA.tick < b.slotB.tick);
    }
  }
  Atomics.store(new Int32Array(stop), 0, 1);
  const written = await done;
  await worker.terminate();
  assert.ok(written > 100, `worker wrote ${written} ticks`);
  assert.ok(reads > 50, `reader validated ${reads} reads`);
  assert.equal(mixed, 0, 'no validated copy mixes two ticks');
  assert.equal(backwards, 0, 'latest never goes back in time');
});
