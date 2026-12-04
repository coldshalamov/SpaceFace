import test from 'node:test';
import assert from 'node:assert/strict';
import { SimVector3 } from '../src/core/entity.js';
import { TransformTable, ColumnVec3 } from '../src/core/transformTable.js';

function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SPECIAL = [0, -0, NaN, Infinity, -Infinity, 1, -1, 1e308, -1e308, 5e-324, 0.1, 3];
function num(r) {
  const k = r();
  if (k < 0.25) return SPECIAL[Math.floor(r() * SPECIAL.length)];
  if (k < 0.5) return Math.floor(r() * 20) - 10;
  return (r() - 0.5) * Math.pow(10, Math.floor(r() * 12) - 4);
}

const same = (a, b) => Object.is(a, b);
function vecEq(a, b) { return same(a.x, b.x) && same(a.y, b.y) && same(a.z, b.z); }
const res = (a) => (typeof a === 'number' ? a : (a && a.x !== undefined ? [a.x, a.y, a.z] : a));

const METHODS = [
  'set', 'setScalar', 'setX', 'setY', 'setZ', 'copy', 'add', 'addScalar', 'addVectors', 'addScaledVector',
  'sub', 'subVectors', 'multiplyScalar', 'divideScalar', 'negate', 'dot', 'lengthSq', 'length', 'normalize',
  'setLength', 'clampLength', 'distanceToSquared', 'distanceTo', 'lerp', 'lerpVectors', 'equals', 'fromArray',
  'toArray', 'clone', 'copyFromOther', 'copyToOther', 'aliasAdd', 'aliasSub', 'aliasLerp', 'aliasAddVectors',
];

test('ColumnVec3 matches SimVector3 bit for bit across every method', () => {
  const r = prng(12345);
  const table = new TransformTable({ capacity: 8 });
  let mismatches = 0, ops = 0;
  const check = (what, a, b) => { ops++; if (!vecEq(a, b)) { mismatches++; assert.fail(what + ' mismatch ' + [a.x, a.y, a.z] + ' vs ' + [b.x, b.y, b.z]); } };
  for (let trial = 0; trial < 400; trial++) {
    const slot = table.allocSlot(trial + 1);
    const S = new SimVector3(num(r), num(r), num(r));
    const C = table.vec('pos', slot);
    C.set(S.x, S.y, S.z);
    // operand pairs: a SimVector3 and a ColumnVec3 holding identical values
    const oS = [new SimVector3(num(r), num(r), num(r)), new SimVector3(num(r), num(r), num(r))];
    const oSlot = [table.allocSlot(1000), table.allocSlot(1001)];
    const oC = oSlot.map((s, i) => table.vec('vel', s).set(oS[i].x, oS[i].y, oS[i].z));
    for (let step = 0; step < 60; step++) {
      const m = METHODS[Math.floor(r() * METHODS.length)];
      const i = r() < 0.5 ? 0 : 1, j = 1 - i;
      const n1 = num(r), n2 = num(r), n3 = num(r);
      const arr = [n1, n2, n3, num(r)];
      // randomly feed the Column operand to the Sim receiver and vice versa
      const useCol = r() < 0.5;
      const opS = (k) => oS[k];
      const opC = (k) => (useCol ? oC[k] : oS[k]);
      let rs, rc;
      switch (m) {
        case 'set': rs = S.set(n1, n2, n3); rc = C.set(n1, n2, n3); break;
        case 'setScalar': rs = S.setScalar(n1); rc = C.setScalar(n1); break;
        case 'setX': rs = S.setX(n1); rc = C.setX(n1); break;
        case 'setY': rs = S.setY(n1); rc = C.setY(n1); break;
        case 'setZ': rs = S.setZ(n1); rc = C.setZ(n1); break;
        case 'copy': rs = S.copy(opS(i)); rc = C.copy(opC(i)); break;
        case 'add': rs = S.add(opS(i)); rc = C.add(opC(i)); break;
        case 'addScalar': rs = S.addScalar(n1); rc = C.addScalar(n1); break;
        case 'addVectors': rs = S.addVectors(opS(i), opS(j)); rc = C.addVectors(opC(i), opC(j)); break;
        case 'addScaledVector': rs = S.addScaledVector(opS(i), n1); rc = C.addScaledVector(opC(i), n1); break;
        case 'sub': rs = S.sub(opS(i)); rc = C.sub(opC(i)); break;
        case 'subVectors': rs = S.subVectors(opS(i), opS(j)); rc = C.subVectors(opC(i), opC(j)); break;
        case 'multiplyScalar': rs = S.multiplyScalar(n1); rc = C.multiplyScalar(n1); break;
        case 'divideScalar': rs = S.divideScalar(n1); rc = C.divideScalar(n1); break;
        case 'negate': rs = S.negate(); rc = C.negate(); break;
        case 'dot': rs = S.dot(opS(i)); rc = C.dot(opC(i)); assert.ok(same(rs, rc), 'dot'); ops++; continue;
        case 'lengthSq': rs = S.lengthSq(); rc = C.lengthSq(); assert.ok(same(rs, rc), 'lengthSq'); ops++; continue;
        case 'length': rs = S.length(); rc = C.length(); assert.ok(same(rs, rc), 'length'); ops++; continue;
        case 'normalize': rs = S.normalize(); rc = C.normalize(); break;
        case 'setLength': rs = S.setLength(n1); rc = C.setLength(n1); break;
        case 'clampLength': rs = S.clampLength(n1, n2); rc = C.clampLength(n1, n2); break;
        case 'distanceToSquared': rs = S.distanceToSquared(opS(i)); rc = C.distanceToSquared(opC(i)); assert.ok(same(rs, rc), 'dts'); ops++; continue;
        case 'distanceTo': rs = S.distanceTo(opS(i)); rc = C.distanceTo(opC(i)); assert.ok(same(rs, rc), 'dt'); ops++; continue;
        case 'lerp': rs = S.lerp(opS(i), n1); rc = C.lerp(opC(i), n1); break;
        case 'lerpVectors': rs = S.lerpVectors(opS(i), opS(j), n1); rc = C.lerpVectors(opC(i), opC(j), n1); break;
        case 'equals': assert.equal(S.equals(opS(i)), C.equals(opC(i))); ops++; continue;
        case 'fromArray': rs = S.fromArray(arr, 1); rc = C.fromArray(arr, 1); break;
        case 'toArray': {
          const a1 = S.toArray([9, 9], 1), a2 = C.toArray([9, 9], 1);
          assert.equal(a1.length, a2.length);
          for (let k = 0; k < a1.length; k++) assert.ok(same(a1[k], a2[k]));
          ops++; continue;
        }
        case 'clone': {
          const a = S.clone(), b = C.clone();
          assert.ok(b instanceof SimVector3 && vecEq(a, b)); // detached plain vector
          b.x = 12345; assert.ok(!same(C.x, 12345) || Number.isNaN(12345)); ops++; continue;
        }
        case 'copyFromOther': { // Column -> Sim and back
          const t = new SimVector3(); t.copy(C); const back = new SimVector3(num(r), 1, 2);
          // SimVector3.copy maps NaN/-0... through `|| 0`, so the copy equals S only after that map.
          check('copy col->sim', t, new SimVector3(1, 1, 1).set(S.x || 0, S.y || 0, S.z || 0));
          C.copy(back); S.copy(back); break;
        }
        case 'copyToOther': {
          const tc = table.vec('prevPos', slot); tc.copy(S);
          const ts = new SimVector3().copy(S);
          check('copy sim->col', tc, ts); break;
        }
        case 'aliasAdd': rs = S.add(S); rc = C.add(C); break;
        case 'aliasSub': rs = S.sub(S); rc = C.sub(C); break;
        case 'aliasLerp': rs = S.lerp(S, n1); rc = C.lerp(C, n1); break;
        case 'aliasAddVectors': rs = S.addVectors(S, S); rc = C.addVectors(C, C); break;
      }
      if (rs !== undefined) { assert.equal(rs, S); assert.equal(rc, C); }
      check(m, S, C);
    }
    for (const s of [slot, ...oSlot]) table.freeSlot(s);
  }
  assert.equal(mismatches, 0);
  assert.ok(ops > 10000);
});

test('isVector3 marker, non-enumerable, and x/y/z accessors', () => {
  const t = new TransformTable({ capacity: 2 });
  const v = t.vec('pos', t.allocSlot(1));
  assert.equal(v.isVector3, true);
  assert.ok(!Object.keys(v).includes('isVector3'));
  v.x = 4; v.y = -0; v.z = NaN;
  assert.equal(t.pos.x[0], 4); assert.ok(Object.is(t.pos.y[0], -0)); assert.ok(Number.isNaN(t.pos.z[0]));
});

test('slots are reused lowest-first and order list matches a reference Map', () => {
  const r = prng(777);
  const cap = 64;
  const t = new TransformTable({ capacity: cap });
  const ref = new Map();        // entityId -> slot, insertion order == spawn order
  const freeRef = new Set();    // reference for lowest-free
  let high = 0, nextId = 1;
  for (let step = 0; step < 20000; step++) {
    if ((r() < 0.55 && ref.size < cap) || ref.size === 0) {
      const id = nextId++;
      const expect = freeRef.size ? Math.min(...freeRef) : high++;
      freeRef.delete(expect);
      const s = t.allocSlot(id);
      assert.equal(s, expect, 'lowest free slot reused');
      ref.set(id, s);
    } else {
      const ids = [...ref.keys()];
      const id = ids[Math.floor(r() * ids.length)];
      const s = ref.get(id);
      assert.equal(t.freeSlot(s), true);
      assert.equal(t.freeSlot(s), false); // double free is a no-op
      ref.delete(id); freeRef.add(s);
      if (r() < 0.2) { // delete-then-reinsert same id goes to the end, like Map
        const s2 = t.allocSlot(id);
        freeRef.delete(s2);
        assert.equal(s2, Math.min(s2, ...freeRef, s2));
        ref.set(id, s2);
      }
    }
    if (step % 37 === 0) {
      const got = [...t].map((s) => t.entityIds[s]);
      assert.deepEqual(got, [...ref.keys()]);
      assert.equal(t.count, ref.size);
    }
  }
  assert.deepEqual([...t].map((s) => t.entityIds[s]), [...ref.keys()]);
});

test('full table throws and external buffer is honoured', () => {
  const buf = new ArrayBuffer(64 + TransformTable.byteLength(2));
  const t = new TransformTable({ capacity: 2, buffer: buf, byteOffset: 64 });
  assert.equal(t.pos.x.buffer, buf);
  assert.equal(t.pos.x.byteOffset, 64);
  t.allocSlot(1); t.allocSlot(2);
  assert.throws(() => t.allocSlot(3), RangeError);
});
