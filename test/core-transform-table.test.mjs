// B1: the lane's crowd core owns state.transforms. One spawn/retire script drives a core-backed
// table and the JS TransformTable side by side: slots, spawn order and every f64 bit must match.
// Also: one holder per core (a second state never aliases the first), a reset's old corpses keep
// their final values, an evicted table keeps working on a JS copy, and core memory never grows.
import test from 'node:test';
import assert from 'node:assert/strict';

// transformTable.js must load on its own first (the core module registers into it, never the reverse).
import {
  TransformTable, ColumnVec3, ENTITY_TRANSFORM_CAPACITY, createEntityTransforms, resetEntityTransforms,
  releaseEntityTransform, bindEntityTransform,
} from '../src/core/transformTable.js';
import { makeEntity } from '../src/core/entity.js';

function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
const ODD = [0, -0, NaN, Infinity, -Infinity, 5e-324, 1.7976931348623157e308, 0.1 + 0.2, -1234.5678];

let core = null;
let CoreTransformTable = null;
let buffer0 = null;
let bytes0 = 0;

test('before the lane core loads, a state gets the JS table', async () => {
  const t = createEntityTransforms();
  assert.equal(t.constructor, TransformTable);
  assert.equal(t.capacity, ENTITY_TRANSFORM_CAPACITY);
  const mod = await import('../src/core/crowdCore/coreTransformTable.js');
  CoreTransformTable = mod.CoreTransformTable;
  assert.equal(createEntityTransforms().constructor, TransformTable); // registered, still not loaded
  const { LANE_CORE_CONFIG, laneCore, preloadLaneCore } = await import('../src/core/crowdCore/loader.js');
  assert.equal(laneCore(), null);
  const a = mod.preloadLaneTransforms(), b = preloadLaneCore();
  core = await a;
  assert.ok(core, 'lane core loaded');
  assert.equal(await b, core, 'one instance per lane');
  assert.equal(laneCore(), core);
  assert.equal(LANE_CORE_CONFIG.maxXf, ENTITY_TRANSFORM_CAPACITY);
  assert.equal(core.xf.capacity, ENTITY_TRANSFORM_CAPACITY);
  assert.ok(core.fly.capacity >= 8192, 'flight columns as large as the old private instance');
  buffer0 = core.memory.buffer; bytes0 = core.memoryBytes();
  const { projectileFlightBackend } = await import('../src/core/projectileFlight.js');
  assert.equal(projectileFlightBackend(), 'wasm');
});

/** Same script on both tables: spawn entities, retire random ones, write odd f64 values. */
function drive(tables, steps, seed) {
  const r = rng(seed);
  const lives = tables.map(() => []);
  let nextId = 1;
  for (let i = 0; i < steps; i++) {
    const spawn = lives[0].length === 0 || (lives[0].length < 3000 && r() < 0.55);
    if (spawn) {
      const x = (r() - 0.5) * 8000, z = (r() - 0.5) * 8000, vx = (r() - 0.5) * 300, vz = (r() - 0.5) * 300;
      const id = nextId++;
      tables.forEach((t, k) => {
        const e = makeEntity({ type: 'asteroid', pos: { x, z }, vel: { x: vx, z: vz } }, t);
        bindEntityTransform(t, e, id);
        lives[k].push(e);
      });
    } else {
      const j = (r() * lives[0].length) | 0;
      tables.forEach((t, k) => { const e = lives[k].splice(j, 1)[0]; assert.equal(releaseEntityTransform(t, e), true); });
    }
    if (i % 5 === 0 && lives[0].length) {
      const j = (r() * lives[0].length) | 0, v = ODD[(r() * ODD.length) | 0], w = r() * 3 - 1.5;
      for (const L of lives) { L[j].pos.y = v; L[j].vel.addScaledVector({ x: 1, y: 2, z: 3 }, w); L[j].prevPos.copy(L[j].pos); }
    }
  }
  return lives;
}

function assertSame(a, b, label) {
  assert.equal(a.count, b.count, label + ' count');
  assert.equal(a.head, b.head, label + ' head');
  assert.equal(a.tail, b.tail, label + ' tail');
  const sa = [...a], sb = [...b];
  assert.deepEqual(sa, sb, label + ' spawn order');
  for (const s of sa) {
    assert.equal(a.isLive(s), true);
    assert.equal(a.nextOf(s), b.nextOf(s));
    for (const f of ['pos', 'prevPos', 'vel']) for (const c of ['x', 'y', 'z']) {
      if (!Object.is(a[f][c][s], b[f][c][s])) assert.fail(`${label} slot ${s} ${f}.${c}: ${a[f][c][s]} vs ${b[f][c][s]}`);
    }
    assert.ok(Object.is(a.entityIds[s], b.entityIds[s]));
  }
}

test('a core-backed table matches the JS table slot for slot, order and f64 bits', () => {
  const state = { transforms: createEntityTransforms() }; // the core is free: this state takes it
  assert.ok(state.transforms instanceof CoreTransformTable && state.transforms.coreBacked);
  assert.equal(state.transforms.pos.x.buffer, core.memory.buffer, 'columns are core memory');
  const ref = new TransformTable({ capacity: ENTITY_TRANSFORM_CAPACITY });
  const lives = drive([state.transforms, ref], 12000, 9);
  assertSame(state.transforms, ref, 'after script');
  // a ColumnVec3 write lands in core memory the core itself reads
  const e = lives[0][0], s = ColumnVec3.slotOf(e.pos);
  e.pos.set(11, 22, 33);
  const X = core.transformColumns();
  assert.equal(X.pos.x[s], 11); assert.equal(X.pos.z[s], 33);
  assert.equal(core.xf.live[s], 1);
  // a second state built now (a throwaway, a harness) runs on JS and never touches this one
  const other = createEntityTransforms();
  assert.equal(other.constructor, TransformTable);
  makeEntity({ type: 'ship', pos: { x: -5, z: -5 } }, other);
  assert.equal(e.pos.x, 11);
  assert.equal(core.memory.buffer, buffer0); assert.equal(core.memoryBytes(), bytes0);
  state.transforms.evict(); // leave the core free for the next test
});

test('a run reset adopts the core, and the old corpses keep their final values', () => {
  const state = { transforms: new TransformTable({ capacity: ENTITY_TRANSFORM_CAPACITY }) }; // made before the core loaded
  resetEntityTransforms(state);
  const first = state.transforms;
  assert.ok(first.coreBacked);
  const corpse = makeEntity({ type: 'ship', pos: { x: 7, z: 8 }, vel: { x: 1, z: 2 } }, first);
  const aliased = corpse.pos;
  // the boot's clear never releases entities: the reset must still keep them off the new table
  resetEntityTransforms(state);
  const second = state.transforms;
  assert.ok(second.coreBacked && second !== first);
  assert.equal(first.coreBacked, false, 'the old table moved to JS storage of its own');
  assert.equal(second.count, 0);
  const fresh = makeEntity({ type: 'ship', pos: { x: -100, z: -200 } }, second);
  assert.equal(ColumnVec3.slotOf(fresh.pos), 0, 'slot 0 again after a reset');
  assert.equal(aliased.x, 7); assert.equal(corpse.pos.z, 8); assert.equal(corpse.vel.z, 2);
  corpse.pos.x = 999;
  assert.equal(fresh.pos.x, -100, 'a corpse never writes the next run\'s tenant');
  assert.equal(ColumnVec3.tableOf(corpse.pos), first);
  assert.equal(first.count, 1);
  assert.equal(releaseEntityTransform(first, corpse), true);
  assert.equal(core.memory.buffer, buffer0);
  second.evict();
});

test('an evicted table keeps running as a JS table with identical future slots', () => {
  const a = { transforms: createEntityTransforms({ claim: true }) };
  const ref = new TransformTable({ capacity: ENTITY_TRANSFORM_CAPACITY });
  const lives = drive([a.transforms, ref], 4000, 21);
  // another state claims the lane core mid-run (its own reset)
  const b = { transforms: null };
  resetEntityTransforms(b);
  assert.ok(b.transforms.coreBacked);
  assert.equal(a.transforms.coreBacked, false);
  assertSame(a.transforms, ref, 'right after eviction');
  // a's entities still read and write their own rows; b's spawns do not disturb them
  const keep = lives[0].map((e) => [e.pos.x, e.pos.z, e.vel.x]);
  for (let i = 0; i < 50; i++) makeEntity({ type: 'ship', pos: { x: i, z: i } }, b.transforms);
  lives[0].forEach((e, i) => { assert.ok(Object.is(e.pos.x, keep[i][0]) && Object.is(e.pos.z, keep[i][1]) && Object.is(e.vel.x, keep[i][2])); });
  // and a keeps allocating lowest-first in spawn order exactly like the JS table it now is
  const r = rng(5);
  for (let i = 0; i < 3000; i++) {
    if (r() < 0.5 && lives[0].length) {
      const j = (r() * lives[0].length) | 0;
      assert.equal(releaseEntityTransform(a.transforms, lives[0].splice(j, 1)[0]), true);
      assert.equal(releaseEntityTransform(ref, lives[1].splice(j, 1)[0]), true);
    } else {
      lives[0].push(makeEntity({ type: 'ship', pos: { x: i, z: -i } }, a.transforms));
      lives[1].push(makeEntity({ type: 'ship', pos: { x: i, z: -i } }, ref));
    }
  }
  assertSame(a.transforms, ref, 'after more churn on the evicted table');
  assert.equal(b.transforms.count, 50);
  b.transforms.evict();
});

test('the core table throws a catchable RangeError when full, and memory never grows', () => {
  const t = createEntityTransforms({ claim: true });
  for (let i = 0; i < ENTITY_TRANSFORM_CAPACITY; i++) t.allocSlot(i);
  assert.throws(() => t.allocSlot(1), RangeError);
  const e = makeEntity({ type: 'ship' }, t); // makeEntity's full-table fallback still applies
  assert.equal(ColumnVec3.tableOf(e.pos), null);
  for (let s = 0; s < ENTITY_TRANSFORM_CAPACITY; s += 2) assert.equal(t.freeSlot(s), true);
  assert.equal(t.freeSlot(0), false);
  assert.equal(t.allocSlot(7), 0);
  core.fly.run(core.fly.capacity, 2, 6, 0.01);
  core.step(1 / 60);
  resetEntityTransforms({ transforms: t });
  assert.equal(core.memory.buffer, buffer0, 'the lane core never grew its memory');
  assert.equal(core.memoryBytes(), bytes0);
});
