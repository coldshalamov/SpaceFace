// Spike A: the pressing census is a yes/no question. These fixtures pin the exact boolean
// the old counting walk answered, including the cases a shortcuts-only rewrite gets wrong:
// a pressing wreck or station (the oracle has no type gate), the excepted hull, and a
// pressing hostile that sits last in visit order.
import test from 'node:test';
import assert from 'node:assert/strict';
import { barkDirector, AFTERMATH_CONTACT_WU } from '../src/systems/barkDirector.js';

function raider(id, x, over = {}) {
  return {
    id, type: 'ship', team: 1, alive: true, pos: { x, z: 0 },
    data: { combat: { targetId: 1 }, ai: { fsm: 'attack' } },
    ...over,
  };
}

function world(entityList, index = null) {
  const player = { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, data: {} };
  const list = [player, ...entityList];
  const state = {
    simTime: 50, tick: 0, playerId: 1,
    entities: new Map(list.map((e) => [e.id, e])),
    entityList: list,
    world: { currentSectorId: 'sector_helios_prime' },
  };
  if (index) {
    state.entityIndex = {
      __spacefaceEntityIndexV1: true, ready: true, version: 1,
      shipLike: index.shipLike || [], stations: index.stations || [], wrecks: index.wrecks || [],
    };
  }
  const dir = Object.create(barkDirector);
  dir.state = state;
  return { state, dir };
}

test('pressing hostile last in the walk is still found', () => {
  const far = raider(10, AFTERMATH_CONTACT_WU + 500);
  const idle = raider(11, 100, { data: { combat: { targetId: 1 }, ai: { fsm: 'idle' } } });
  const last = raider(12, 200);
  const { dir } = world([far, idle, last]);
  assert.ok(dir._hostilesStillPressing() > 0);
});

test('excepted hull is the only pressing one: silence', () => {
  const { dir } = world([raider(10, 200), raider(11, 300)]);
  assert.equal(dir._hostilesStillPressing(10) > 0, true, 'second raider still presses');
  assert.equal(dir._hostilesStillPressing(11) > 0, true, 'first raider still presses');
  const solo = world([raider(10, 200)]);
  assert.equal(solo.dir._hostilesStillPressing(10), 0);
});

test('no pressing hostile: far, idle and dead hulls do not count', () => {
  const far = raider(10, AFTERMATH_CONTACT_WU + 1);
  const idle = raider(11, 100, { data: { combat: { targetId: 1 }, ai: { fsm: 'idle' } } });
  const dead = raider(12, 100, { alive: false });
  const { dir } = world([far, idle, dead]);
  assert.equal(dir._hostilesStillPressing(), 0);
});

test('a pressing station and a pressing wreck count, as the oracle always allowed', () => {
  const station = raider(20, 150, { type: 'station' });
  assert.ok(world([station]).dir._hostilesStillPressing() > 0);
  const wreck = raider(21, 150, { type: 'wreck' });
  assert.ok(world([wreck]).dir._hostilesStillPressing() > 0);
});

test('an ordinary activity order is not pressing: loiter, another target, forced flight and beyond reach', () => {
  const loiter = raider(10, 100, { data: { combat: { targetId: 1 }, ai: { activity: { kind: 'loiter', targetId: 1 } } } });
  assert.equal(world([loiter]).dir._hostilesStillPressing(), 0, 'loiter at the player does not press');
  const otherTarget = raider(11, 100, { data: { combat: { targetId: 1 }, ai: { activity: { kind: 'attack_run', targetId: 999 } } } });
  assert.equal(world([otherTarget]).dir._hostilesStillPressing(), 0, 'attack_run at another ship does not press the player');
  const fleeing = raider(12, 100, { data: { combat: { targetId: 1 }, ai: { activity: { kind: 'attack_run', targetId: 1 }, forceFlee: true } } });
  assert.equal(world([fleeing]).dir._hostilesStillPressing(), 0, 'a forced flight drops the attack order');
  const far = raider(13, AFTERMATH_CONTACT_WU + 1, { data: { combat: { targetId: 1 }, ai: { activity: { kind: 'attack_run', targetId: 1 } } } });
  assert.equal(world([far]).dir._hostilesStillPressing(), 0, 'attack_run at the player beyond contact reach does not press');
});

test('indexed lanes: a pressing wreck in the last lane is found; order does not matter', () => {
  const far = raider(10, AFTERMATH_CONTACT_WU + 500);
  const wreck = raider(21, 150, { type: 'wreck' });
  const { dir } = world([far, wreck], { shipLike: [far], wrecks: [wreck] });
  assert.ok(dir._hostilesStillPressing() > 0);
  const quiet = world([far], { shipLike: [far] });
  assert.equal(quiet.dir._hostilesStillPressing(), 0);
});
