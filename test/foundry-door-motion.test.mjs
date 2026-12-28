import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4, Scene } from 'three';
import { FOUNDRY_FLOOR_TOP_Y, FOUNDRY_GATEHOUSE, planFoundryHall } from '../src/data/foundryHall.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';

test('the lift clears a boost through a loaded bay before the normal lamp beat ends', async t => {
  const hall = planFoundryHall({ at: { x: -601, z: 283 } });
  const set = createFoundrySet(new Scene(), { loadPart: async () => null });
  t.after(() => set.dispose());
  await set.ready;
  const wall = hall.solids.find(toy => toy.hallPiece === 'wall');
  const anchor = { pos: wall.pos, data: { foundryHallPiece: 'wall', roomToyId: wall.id } };
  const { x, z } = hall.gateDoor.pos;
  const ship = { id: 1, radius: 20, isPlayer: true, type: 'ship', pos: { x: x + 280, z } };
  const pack = { id: 2, type: 'ship', data: { runCohort: 'survival' }, pos: { x: x - 28, z } };
  const advance = depth => {
    ship.pos.x = x + depth;
    set.installBanks([anchor, pack, ship], 1);
    set.frame(1 / 60);
    return set.gateOpen;
  };
  assert.equal(advance(258), 0);
  const first = advance(130);
  const second = advance(80);
  assert.ok(first > 0 && second > first && second < 1);
  assert.equal(advance(35), 1);
  assert.equal(advance(-70), 1);
  assert.equal(advance(55), 1, 'the shutters cannot close on a reversing pilot');
});

test('Foundry writes blast-door instances for actual motion or lamp phase, independent of bank yaw', async t => {
  const hall = planFoundryHall({ at: { x: 0, z: 0 } });
  const set = createFoundrySet(new Scene(), { loadPart: async () => null });
  t.after(() => set.dispose());
  await set.ready;
  const leaves = set.root.getObjectByName('Foundry blast door leaves');
  const lamps = set.root.getObjectByName('Foundry blast door lamps');
  const gateIndex = hall.doors.findIndex(door => door.opening === true);
  const gate = hall.doors[gateIndex];
  const piece = hall.solids.find(toy => toy.hallPiece === 'wall');
  const anchor = { pos: piece.pos, data: { foundryHallPiece: piece.hallPiece, roomToyId: piece.id } };
  const body = {
    id: 9001, type: 'ship', alive: true, radius: 60, data: { runCohort: 'survival' },
    pos: { x: gate.pos.x - gate.normal.x * 90, z: gate.pos.z - gate.normal.z * 90 },
  };
  const matrix = new Matrix4();
  const lampWidth = () => {
    lamps.getMatrixAt(gateIndex * 2, matrix);
    return Math.hypot(...matrix.elements.slice(0, 3));
  };
  const sampleLeaf = () => {
    leaves.getMatrixAt(gateIndex * 4, matrix);
    return matrix.elements.slice();
  };
  const attrs = [leaves.instanceMatrix, leaves.instanceColor, lamps.instanceMatrix];
  const versions = () => attrs.map(attribute => attribute.version);
  const writes = [];
  for (const [mesh, method] of [[leaves, 'setMatrixAt'], [leaves, 'setColorAt'], [lamps, 'setMatrixAt']]) {
    const write = mesh[method];
    const slots = [];
    writes.push(slots);
    mesh[method] = function(index, value) {
      slots.push(index);
      return write.call(this, index, value);
    };
  }
  const counts = () => writes.map(slots => slots.length);
  const clear = () => { for (const slots of writes) slots.length = 0; };

  set.installBanks([anchor], 1);
  set.frame(0);
  assert.deepEqual(counts(), [88, 88, 38], 'the first frame publishes every door and its three extra pairs of telescoping leaves');
  const shut = sampleLeaf();
  const panels = [gateIndex * 4, 76, 80, 84].flatMap(i => [i, i + 2]);
  for (const i of panels) {
    leaves.getMatrixAt(i, matrix);
    const m = matrix.elements;
    assert.equal(m[13] - m[5] / 2, FOUNDRY_FLOOR_TOP_Y);
    assert.equal(m[13] + m[5] / 2, FOUNDRY_GATEHOUSE.top - 8, 'shutter meets the underside of the fixed lintel');
  }
  const firstVersions = versions();
  clear();
  set.frame(0.02);
  assert.deepEqual(counts(), [0, 0, 0]);
  assert.deepEqual(versions(), firstVersions);
  assert.deepEqual(sampleLeaf(), shut);

  set.installBanks([anchor, body], 1);
  set.frame(0.02);
  assert.deepEqual(counts(), [0, 0, 2], 'first warning lights only the affected door');
  assert.deepEqual(writes[2], [gateIndex * 2, gateIndex * 2 + 1]);
  assert.equal(lampWidth(), 6);
  clear();
  const litVersions = versions();
  set.frame(0.03);
  assert.deepEqual(counts(), [0, 0, 0], 'the stationary lit warning does not republish');
  assert.deepEqual(versions(), litVersions);
  assert.equal(lampWidth(), 6);
  set.frame(0.15);
  assert.deepEqual(counts(), [0, 0, 2]);
  assert.ok(lampWidth() < 0.001, 'the next warning beat still turns off');
  set.frame(0, null, { flashReduce: true });
  assert.equal(lampWidth(), 6, 'reduced flashing holds the same warning steady');
  set.frame(0.6);
  assert.equal(set.gateOpen, 0);
  clear();
  set.frame(0.25);
  assert.ok(set.gateOpen > 0 && set.gateOpen < 1, 'the first visible grind still moves the gate');
  assert.deepEqual(writes[0], panels.flatMap(i => [i, i + 1]));
  assert.notDeepEqual(sampleLeaf(), shut);
  assert.equal(writes[1].length, 0);
  set.frame(0.9);
  assert.equal(set.gateOpen, 1);
  for (const i of panels) {
    leaves.getMatrixAt(i, matrix);
    const m = matrix.elements;
    const centre = Math.abs(m[14] - gate.local.z);
    assert.ok(centre - m[10] / 2 >= gate.halfWidth, 'even the rearmost panel clears the capital ship');
    assert.ok(centre + m[10] / 2 <= FOUNDRY_GATEHOUSE.hz + 1, 'the steel is inside the jamb cover');
  }
  clear();
  set.frame(0.005);
  assert.deepEqual(counts(), [0, 0, 0], 'holding open between lamp beats keeps the current buffers');

  const beforeBankYaw = sampleLeaf();
  const bank = { rot: 0.5, pos: { x: 30, z: -18 }, data: { roomKind: 'plate', roomToyId: 'foundry_plate_test' } };
  set.installBanks([anchor, body, bank], 2);
  set.frame(0);
  assert.deepEqual(counts(), [0, 0, 0], 'a turned bank leaves all other doors alone');
  assert.deepEqual(sampleLeaf(), beforeBankYaw, 'the shutter stays in its guides');
});
