import test from 'node:test';
import assert from 'node:assert/strict';
import { createRaid, advanceRaid, restoreRaid } from '../src/features/convoyRaid/controller.js';

const DT = 1 / 60;
const body = (props = {}) => ({ x: 0, z: 0, vx: 0, vz: 0, hp: 100, mass: 10, ...props });
const playerAt = (x = 0, z = 0) => ({ id: 'player', x, z, vx: 0, vz: 0, hp: 100 });
function trainWith(bodies, couplers = [], targetId = 'T') {
  return { bodies, couplers, targetId, braceUntil: 0, routeDistance: 0 };
}
function startedRaid(train, mode = 'escort') {
  const raid = createRaid({ train, runId: 'night-r065', seed: 7, simTime: 0 });
  advanceRaid(raid, { train, simTime: 0, dt: 0, player: playerAt() }, [{ type: 'choose', choice: mode }]);
  assert.equal(raid.phase, 'running');
  return raid;
}
function counted(counter, props) {
  const b = body(props);
  const rawId = props.id;
  Object.defineProperty(b, 'id', { enumerable: true, get() { counter.n++; return rawId; } });
  return b;
}

test('duplicate coupler ids keep the first winner for crime evidence', () => {
  const train = trainWith([
    body({ id: 'tug', role: 'tug' }),
    body({ id: 'T', x: 10 }),
    body({ id: 'U', x: 20 }),
  ], [
    { id: 'joint', aId: 'leftEnd', bId: 'T', severed: false, braceUntil: 0 },
    { id: 'joint', aId: 'rightEnd', bId: 'T', severed: false, braceUntil: 0 },
  ]);
  const raid = startedRaid(train);
  const effects = advanceRaid(raid, { train, simTime: DT, dt: DT, player: playerAt(10) }, [
    { type: 'damageCoupler', id: 'dmg-1', couplerId: 'joint', amount: 0.5, actor: 'player' },
    { type: 'damageCoupler', id: 'dmg-2', couplerId: 'joint', amount: 0.5, actor: 'player' },
  ]);
  assert.deepEqual(effects.slice(0, 4).map((e) => e.type), ['crime', 'message', 'damageCoupler', 'damageCoupler']);
  assert.equal(effects[0].targetId, 'leftEnd');
  assert.equal(raid.noise, 25);
});

test('textId equality is string/number coercion truncated at 120 chars', () => {
  const cases = [
    ['number body, string command hits', 12, '12', true],
    ['string body, number command hits', '12', 12, true],
    ['leading zero is not numeric equality', '007', 7, false],
    ['non-id body and null command share the empty key', true, null, true],
    ['difference beyond char 120 is truncated away', 'a'.repeat(121), `${'a'.repeat(120)}b`, true],
    ['difference inside the kept prefix still misses', 'a'.repeat(121), `${'a'.repeat(119)}b`, false],
  ];
  for (const [name, specialId, commandTargetId, expected] of cases) {
    const train = trainWith([
      body({ id: 'tug', role: 'tug' }),
      body({ id: 'T', x: 10 }),
      body({ id: specialId, x: 20 }),
    ]);
    const raid = startedRaid(train);
    advanceRaid(raid, { train, simTime: DT, dt: DT, player: playerAt(10) },
      [{ type: 'attack', id: `atk-${name}`, actor: 'other', targetId: commandTargetId }]);
    assert.equal(raid.underAttack, expected, name);
  }
});

test('attack relevance reaches escorts with the same textId equality', () => {
  for (const [targetId, expected] of [['12', true], ['012', false]]) {
    const train = trainWith([body({ id: 'tug', role: 'tug' }), body({ id: 'T', x: 10 })]);
    const raid = startedRaid(train);
    advanceRaid(raid, {
      train, simTime: DT, dt: DT, player: playerAt(10),
      escorts: [body({ id: 12 })],
    }, [{ type: 'attack', id: `esc-${targetId}`, actor: 'other', targetId }]);
    assert.equal(raid.underAttack, expected, `targetId ${targetId}`);
  }
});

test('duplicate body ids keep the first stranded winner in escort orders', () => {
  const train = trainWith([
    body({ id: 'tug', role: 'tug', x: 0, z: 0 }),
    body({ id: 'T', x: 300, z: 0 }),
    body({ id: 'dup', x: 111, z: 11 }),
    body({ id: 'dup', x: 222, z: 22 }),
  ]);
  const raid = startedRaid(train);
  raid.nextEscortThinkAt = 0;
  const effects = advanceRaid(raid, {
    train, simTime: 1, dt: DT, player: playerAt(300),
    escorts: [body({ id: 'e1' }), body({ id: 'e2' })],
  });
  const orders = effects.filter((e) => e.type === 'escortOrder');
  assert.equal(orders.length, 2);
  assert.equal(orders[0].mode, 'recover');
  assert.equal(orders[0].targetId, 'T');
  assert.equal(orders[1].mode, 'recover');
  assert.equal(orders[1].targetId, 'dup');
  assert.equal(orders[1].x, 111);
  assert.equal(orders[1].z, 11);
});

// Hand-derived: one table build reads each of the 6 body ids and each of the
// 4 escort ids exactly once. The old per-lookup scans read 16 body ids
// (6 miss + 2 hit + 6 miss + 2 settle hit) and 6 escort ids (3 + 3).
test('repeated lookups in one decision visit each candidate row once', () => {
  const bodyReads = { n: 0 };
  const escortReads = { n: 0 };
  const train = trainWith([
    counted(bodyReads, { id: 'tug', role: 'tug' }),
    counted(bodyReads, { id: 'T' }),
    counted(bodyReads, { id: 'x' }),
    counted(bodyReads, { id: 'y' }),
    counted(bodyReads, { id: 'z' }),
    counted(bodyReads, { id: 'w' }),
  ]);
  const raid = startedRaid(train);
  const escorts = ['e0', 'e1', 'e2', 'e3'].map((id) => counted(escortReads, { id }));
  bodyReads.n = 0;
  escortReads.n = 0;
  const effects = advanceRaid(raid, {
    train, simTime: DT, dt: DT, player: playerAt(), escorts,
  }, [
    { type: 'attack', id: 'a1', actor: 'other', targetId: 'e2' },
    { type: 'attack', id: 'a2', actor: 'other', targetId: 'T' },
    { type: 'bodyLost', id: 'b1', actor: 'other', bodyId: 'e2' },
    { type: 'abandon', id: 'ab1' },
  ]);
  assert.equal(bodyReads.n, 6);
  assert.equal(escortReads.n, 4);
  assert.equal(raid.underAttack, true);
  assert.equal(raid.phase, 'settled');
  assert.deepEqual(effects.map((e) => e.type), ['settlement']);
  assert.equal(effects[0].outcome, 'abandoned');
});

test('defend keeps the first raider winner and the two-row cap', () => {
  const mk = (raiders) => {
    const train = trainWith([body({ id: 'tug', role: 'tug' }), body({ id: 'T' })]);
    const raid = startedRaid(train);
    advanceRaid(raid, { train, simTime: DT, dt: DT, player: playerAt(), raiders },
      [{ type: 'defend', id: 'def-1', actor: 'player', raiderId: 'r', damage: 5 }]);
    return raid;
  };
  assert.equal(mk([body({ id: 'r', x: 0 }), body({ id: 'r', x: 10000 })]).defended, true);
  assert.equal(mk([body({ id: 'a', x: 9000 }), body({ id: 'b', x: 9000 }), body({ id: 'r', x: 0 })]).defended, false);
});

test('orders see removal and same-id respawn; empty escorts replace retained orders', () => {
  const train = trainWith([
    body({ id: 'tug', role: 'tug', x: 0 }),
    body({ id: 'T', x: 100 }),
    body({ id: 'dup', x: 111, z: 11 }),
  ]);
  const raid = startedRaid(train);
  const tick = (simTime, escorts) => {
    raid.nextEscortThinkAt = 0;
    return advanceRaid(raid, { train, simTime, dt: DT, player: playerAt(100), escorts });
  };
  const e1 = body({ id: 'e1' });
  const e2 = body({ id: 'e2' });
  let fx = tick(1, [e1, e2]);
  assert.equal(fx.filter((e) => e.type === 'escortOrder')[1].x, 111);
  train.bodies[2] = body({ id: 'dup', x: 222, z: 22 });
  fx = tick(2, [e1, e2]);
  assert.equal(fx.filter((e) => e.type === 'escortOrder')[1].x, 222);
  train.bodies.splice(2, 1);
  fx = tick(3, [e1, e2]);
  const guardOrders = fx.filter((e) => e.type === 'escortOrder');
  assert.equal(guardOrders[1].mode, 'guard');
  assert.equal(guardOrders[1].targetId, 'T');
  const retained = raid.escortOrders;
  const snapshot = JSON.parse(JSON.stringify(retained));
  tick(4, []);
  assert.deepEqual(raid.escortOrders, []);
  assert.deepEqual(retained, snapshot);
  tick(5, [e1]);
  assert.equal(raid.escortOrders.length, 1);
  assert.equal(raid.escortOrders[0].mode, 'recover');
  train.bodies = [];
  fx = tick(6, [e1]);
  assert.deepEqual(fx.filter((e) => e.type === 'settlement').map((e) => e.outcome), ['convoy_lost']);
});

test('escort cap applies before the live filter and kept indices drive doctrine', () => {
  const train = trainWith([
    body({ id: 'tug', role: 'tug', x: 0 }),
    body({ id: 'T', x: 100 }),
    body({ id: 'U', x: 200 }),
  ]);
  const raid = startedRaid(train);
  raid.nextEscortThinkAt = 0;
  advanceRaid(raid, {
    train, simTime: 1, dt: DT, player: playerAt(100),
    escorts: [body({ id: 'e0', hp: 0 }), body({ id: 'e1' }), body({ id: 'e2' }), body({ id: 'e3' })],
  });
  assert.deepEqual(raid.escortOrders.map((o) => o.escortId), ['e1', 'e2']);
  assert.deepEqual(raid.escortOrders.map((o) => o.mode), ['recover', 'recover']);
  assert.deepEqual(raid.escortOrders.map((o) => o.targetId), ['T', 'U']);
});

test('command-loop table is built at first use, after that command is read', () => {
  const train = trainWith([
    body({ id: 'tug', role: 'tug', x: 0 }),
    body({ id: 'T', x: 0 }),
    body({ id: 'U', x: 50 }),
  ]);
  const raid = startedRaid(train);
  const respawned = body({ id: 'T', x: 900, z: 900 });
  const first = { type: 'bodyLost', bodyId: 'U', actor: 'other' };
  Object.defineProperty(first, 'id', {
    enumerable: true,
    get() { train.bodies[1] = respawned; return 'swap-1'; },
  });
  advanceRaid(raid, {
    train, simTime: DT, dt: DT, player: playerAt(900, 900),
    raiders: [body({ id: 'r1', x: 900, z: 900 })],
  }, [
    first,
    { type: 'defend', id: 'def-1', actor: 'player', raiderId: 'r1', damage: 5 },
  ]);
  assert.equal(raid.defended, true);
});

test('post-loop decisions rebuild the table after the command loop', () => {
  const train = trainWith([
    body({ id: 'tug', role: 'tug', x: 0 }),
    body({ id: 'T', x: 0 }),
    body({ id: 'U', x: 50 }),
  ]);
  const raid = startedRaid(train);
  const respawned = body({ id: 'T', x: 777 });
  const second = { type: 'bodyLost', bodyId: 'U', actor: 'other' };
  Object.defineProperty(second, 'id', {
    enumerable: true,
    get() { train.bodies[1] = respawned; return 'swap-2'; },
  });
  advanceRaid(raid, { train, simTime: DT, dt: DT, player: playerAt(777) }, [
    { type: 'attack', id: 'a1', actor: 'other', targetId: 'T' },
    second,
  ]);
  assert.equal(raid.previousTarget.x, 777);
});

test('command cap reads at most sixteen entries and a settle stops the scan', () => {
  const mk = () => {
    const train = trainWith([body({ id: 'tug', role: 'tug' }), body({ id: 'T' }), body({ id: 'U' })]);
    return { train, raid: startedRaid(train) };
  };
  const countedList = (list) => {
    const reads = { n: 0 };
    const proxy = new Proxy(list, {
      get(target, prop, receiver) {
        if (typeof prop === 'string' && /^\d+$/.test(prop)) reads.n++;
        return Reflect.get(target, prop, receiver);
      },
    });
    return { proxy, reads };
  };
  {
    const { train, raid } = mk();
    const list = [
      { type: 'abandon', id: 'ab-1' },
      ...Array.from({ length: 999 }, (_, i) => ({ type: 'attack', id: `f${i}`, actor: 'other', targetId: 'missing' })),
    ];
    const { proxy, reads } = countedList(list);
    const fx = advanceRaid(raid, { train, simTime: DT, dt: DT, player: playerAt() }, proxy);
    assert.equal(reads.n, 1);
    assert.equal(fx[0].outcome, 'abandoned');
  }
  {
    const { train, raid } = mk();
    const list = [
      ...Array.from({ length: 16 }, (_, i) => ({ type: 'attack', id: `a${i}`, actor: 'other', targetId: 'missing' })),
      { type: 'bodyLost', id: 'late', actor: 'player', bodyId: 'U' },
    ];
    const { proxy, reads } = countedList(list);
    advanceRaid(raid, { train, simTime: DT, dt: DT, player: playerAt() }, proxy);
    assert.equal(reads.n, 16);
    assert.deepEqual(raid.collateralIds, []);
    assert.equal(raid.crimeCommitted, false);
  }
});

test('nearest freight ignores dead bodies when judging abandonment', () => {
  const train = trainWith([
    body({ id: 'tug', role: 'tug', x: 2000 }),
    body({ id: 'T', x: 2000 }),
    body({ id: 'dead', x: 0, hp: 0 }),
  ]);
  const raid = startedRaid(train);
  raid.nextEscortThinkAt = 1e9;
  advanceRaid(raid, { train, simTime: DT, dt: DT, player: playerAt(0) });
  assert.ok(Math.abs(raid.awayS - DT) < 1e-9);
  assert.ok(raid.lostIds.includes('dead'));
  advanceRaid(raid, { train, simTime: 2 * DT, dt: DT, player: playerAt(0) });
  assert.ok(Math.abs(raid.awayS - 2 * DT) < 1e-9);
});

test('restore id lists dedupe, cap, then filter to known bodies', () => {
  const train = trainWith([
    body({ id: 'tug', role: 'tug' }), body({ id: 'T' }), body({ id: 'U' }),
    body({ id: 'V' }), body({ id: 'W' }), body({ id: 'X' }),
  ]);
  const saved = {
    schemaVersion: 1, runId: 'night-r065', seed: 7, phase: 'running', mode: 'escort',
    targetId: 'T', lastSimTime: 3, startedAt: 0,
    lostIds: ['ghost', 'U', 'V', 'W', 'X', 'tug', 'T'],
    commandReceipts: ['k1', 'k2', 'k1', '', null, 7, '7'],
    collateralIds: [], notified: [],
  };
  const restored = restoreRaid(saved, { train, simTime: 3 });
  assert.deepEqual(restored.lostIds, ['U', 'V', 'W', 'X', 'tug']);
  assert.deepEqual(restored.commandReceipts, ['k1', 'k2', '7']);
});
