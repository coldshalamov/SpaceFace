// The picture reads about sixty fields of every live body each step, which is quick only while bodies share a
// layout: the same fields, added in the same order. This checks the fields themselves. Asking the engine which
// layout it chose needs its private test hooks, and their answers change between Node versions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEntity } from '../src/core/entity.js';
import { TransformTable } from '../src/core/transformTable.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';

const LATE_FIELDS = [
  'quat', 'carry', '_nozzleControl', '_levelTick', '_bowTick',
  'combatSpeed', 'tetherable', 'immortal', 'stableEntityKey', '_flightFrameTravel',
];

test('every body is born with the same fields in the same order', () => {
  const table = new TransformTable({ capacity: 64 });
  const fields = spec => Object.getOwnPropertyNames(makeEntity(spec, table));
  const ship = fields({ type: 'ship', radius: 4, mass: 2 });
  for (const name of LATE_FIELDS) assert.ok(ship.includes(name), `${name} would arrive late`);
  for (const spec of [
    { type: 'asteroid', radius: 2.5, mass: 3.25 },
    { type: 'drone', occupantGeneration: 12345 },
    { tetherable: true, carry: { flame: 1 }, type: 'wreck', combatSpeed: 42.5 },
    { type: 'payload', hp: 5, maxHp: 9, activity: {} },
  ]) assert.deepEqual(fields(spec), ship, spec.type);
});

test('a given occupant generation is not kept, and stays out of a copy of the body', () => {
  const body = makeEntity({ type: 'drone', occupantGeneration: 12345 });
  assert.equal(body.occupantGeneration, null);
  assert.equal(Object.keys(body).includes('occupantGeneration'), false);
});

test('ending a throw clears carry without delete', () => {
  const body = makeEntity({ type: 'asteroid', radius: 3 });
  body.carry = { flame: 1, knock: 0, pierce: 0, bounce: 0, expiresTick: 10 };
  const state = {
    mode: 'menu',
    tick: 999,
    thrownCarryBodies: new Map([[body, body.occupantGeneration]]),
  };
  collisionConsequences.update(0, state);
  assert.equal(body.carry, undefined);
  assert.equal(state.thrownCarryBodies.has(body), false);
});

test('a fresh body\'s JSON has none of the late names', () => {
  const body = makeEntity({ type: 'ship', radius: 2 });
  const raw = JSON.stringify(body);
  const parsed = JSON.parse(raw);
  for (const name of LATE_FIELDS) {
    assert.equal(name in parsed, false, name);
    assert.equal(raw.includes(`"${name}"`), false, name);
  }
});
