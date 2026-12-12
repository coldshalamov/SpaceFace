import assert from 'node:assert/strict';
import test from 'node:test';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';

const START = 600, DUR = 60;
const MARKS = [-9.6, 0, 9.6]; // radius 20 hull at rot 0: -0.48r, 0, +0.48r

function makeFx(reduced) {
  const sparks = [];
  const fx = Object.assign(Object.create(PowerFx.prototype), {
    time: START / 60, host: {}, local: { x: 0, z: 0 }, reduced, tells: new Map(),
    _spark(...args) { sparks.push(args); }, _lane() {},
  });
  return { fx, sparks };
}

function makeState() {
  const player = { id: 1, alive: true, occupantGeneration: 1, pos: { x: 260, z: 0 } };
  const dart = {
    id: 7, rot: 0, radius: 20, alive: true, occupantGeneration: 3,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: { enemyTypeId: 'detonator_dart' },
  };
  return {
    tick: START, simTime: START / 60, playerId: 1,
    entities: new Map([[1, player], [7, dart]]),
  };
}

const fuseTell = () => ({
  entityId: 7, targetId: 1, doctrineId: 'detonator_run', kind: 'detonator_fuse',
  phase: 'fuse_cue', tick: START, durationTicks: DUR,
  sourceGeneration: 3, targetGeneration: 1,
  sourceX: 0, sourceZ: 0, targetX: 260, targetZ: 0,
});

// Sustain one frame at a cue offset; returns the (single) hull spark row.
function stage(fx, sparks, state, offset) {
  state.tick = START + offset;
  state.simTime = state.tick / 60;
  fx.time = state.simTime;
  sparks.length = 0;
  fx._sustainTells(state);
  return sparks;
}

test('catch retires the dive lane but keeps the nose lit through tow until the real contact', () => {
  const { fx, sparks } = makeFx({ motion: true });
  const state = makeState();
  const dart = state.entities.get(7);
  fx.telegraph(fuseTell(), state);
  fx.lineDartFuse({ entityId: 7, sourceGeneration: 3, tick: START + 5, armAtTick: null });
  fx.endDoctrineTell({ ...fuseTell(), phase: 'breakaway', tick: START + 6 });
  fx.telegraph({ ...fuseTell(), sourceGeneration: undefined }, state);
  assert.equal(fx.tells.size, 1, 'late local dive receipt cannot replace the Line');
  dart.pos.x = 204;
  dart.rot = Math.PI;
  assert.equal(stage(fx, sparks, state, 90)[0][0], 204 - 9.6);
  fx.spendDartFuse({ entityId: 7, occupantGeneration: 2 });
  assert.equal(stage(fx, sparks, state, 91).length, 1);
  fx.spendDartFuse({ entityId: 7, occupantGeneration: 3 });
  assert.equal(stage(fx, sparks, state, 92).length, 0);
});

const marksAt = (reduced) => {
  const { fx, sparks } = makeFx(reduced);
  const state = makeState();
  fx.telegraph(fuseTell(), state);
  return [3, 30, 57].map(offset => {
    const rows = stage(fx, sparks, state, offset);
    assert.equal(rows.length, 1, `one hull spark at +${offset}t`);
    return rows[0];
  });
};

test('the exact detonator fuse steps one steady mark tail to nose on its real timeline', () => {
  const { fx, sparks } = makeFx({ motion: false, flash: false });
  const state = makeState();
  fx.telegraph(fuseTell(), state);
  fx.telegraph(fuseTell(), state);
  assert.equal(fx.tells.size, 1, 'one tell entry, no duplicate');

  const seen = [];
  for (const offset of [3, 18, 30, 57, 60]) {
    const rows = stage(fx, sparks, state, offset);
    assert.equal(rows.length, 1, `single signal at +${offset}t (no extra particles)`);
    const [x, , z, , , , , life, size0, , , , r0, g0, b0] = rows[0];
    assert.ok(Math.abs(life - 0.055) < 1e-9, 'reuses the hull signal life');
    assert.deepEqual([r0, g0, b0], [3.2, 1.6, 0.45], 'burst colour at steady gain 1, no flicker');
    seen.push({ offset, x, z, size0 });
  }
  assert.deepEqual(seen.map(s => s.x), [MARKS[0], MARKS[0], MARKS[1], MARKS[2], MARKS[2]],
    'stepped tail, tail, mid, nose, nose-held at the end tick');
  assert.ok(seen.every(s => s.z === 0), 'marks ride the spine');
  assert.ok(seen[0].size0 < seen[2].size0 && seen[2].size0 < seen[3].size0,
    'signal size still grows on the fuse timeline');

  const rows = stage(fx, sparks, state, DUR + 1);
  assert.equal(rows.length, 0, 'exact lifetime ends: spent dart carries no mark');
  assert.equal(fx.tells.size, 0);
});

test('reduced motion keeps the same stepped marks and steady gain', () => {
  for (const row of marksAt({ motion: true, flash: true })) {
    assert.deepEqual([row[12], row[13], row[14]], [3.2, 1.6, 0.45]);
  }
  const xs = marksAt({ motion: true, flash: true }).map(row => row[0]);
  assert.deepEqual(xs, MARKS, 'identical tail/mid/nose steps under reduced motion');
});

test('cancellation (breakaway) clears the mark immediately', () => {
  const { fx, sparks } = makeFx({ motion: false, flash: false });
  const state = makeState();
  fx.telegraph(fuseTell(), state);
  assert.equal(stage(fx, sparks, state, 30).length, 1, 'mid-fuse mark lit');
  fx.endDoctrineTell({
    entityId: 7, sourceGeneration: 3, targetId: 1, targetGeneration: 1, tick: START + 31,
  });
  assert.equal(fx.tells.size, 0);
  assert.equal(stage(fx, sparks, state, 32).length, 0, 'no mark after cancellation');
});
