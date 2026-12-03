import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4, Scene } from 'three';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';

test('Foundry writes blast-door instances only for changed motion, lamp phase or bank yaw', async t => {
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
  assert.deepEqual(counts(), [76, 76, 38], 'the first frame publishes every authored door');
  const shut = sampleLeaf();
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
  set.frame(0.6);
  assert.equal(set.gateOpen, 0);
  clear();
  set.frame(0.25);
  assert.ok(set.gateOpen > 0 && set.gateOpen < 1, 'the first visible grind still moves the gate');
  assert.deepEqual(writes[0], [0, 1, 2, 3].map(offset => gateIndex * 4 + offset));
  assert.notDeepEqual(sampleLeaf(), shut);
  assert.equal(writes[1].length, 0);
  set.frame(0.9);
  assert.equal(set.gateOpen, 1);
  clear();
  set.frame(0.005);
  assert.deepEqual(counts(), [0, 0, 0], 'holding open between lamp beats keeps the current buffers');

  const beforeBankYaw = sampleLeaf();
  const bank = { rot: 0.5, pos: { x: 30, z: -18 }, data: { roomKind: 'plate', roomToyId: 'foundry_plate_test' } };
  set.installBanks([anchor, body, bank], 2);
  set.frame(0);
  assert.deepEqual(counts(), [76, 0, 38], 'the existing bank-pose turn invalidates every door matrix');
  assert.notDeepEqual(sampleLeaf().slice(0, 12), beforeBankYaw.slice(0, 12));
  assert.deepEqual(sampleLeaf().slice(12), beforeBankYaw.slice(12));
});
