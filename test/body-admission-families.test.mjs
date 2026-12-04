import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyAdmissionFamilyKey, bodyFamilyApplies, createBodyFamilyLedger } from '../src/render/bodyAdmissionFamilies.js';

const hull = (extra = {}) => ({ type: 'ship', data: { defId: 'ship_wasp', silhouette: 'drone_swarm', lootTableId: 'wasp_swarmer', ...extra } });

test('same archetype shares a family key; a different hull does not', () => {
  assert.equal(bodyAdmissionFamilyKey(hull()), bodyAdmissionFamilyKey(hull({ fittings: [1] })));
  assert.notEqual(bodyAdmissionFamilyKey(hull()), bodyAdmissionFamilyKey(hull({ lootTableId: 'reaver_pirate' })));
  assert.equal(bodyAdmissionFamilyKey({ type: 'ship', data: {} }), null);
});

test('only hulls and drops use the family latch; rocks keep their own lane', () => {
  assert.equal(bodyFamilyApplies({ type: 'ship' }), true);
  assert.equal(bodyFamilyApplies({ type: 'asteroid' }), false);
});

test('a family landing releases every waiting sibling at once (no one-compile-per-beat reveal)', () => {
  const ledger = createBodyFamilyLedger();
  const key = bodyAdmissionFamilyKey(hull());
  const bodies = Array.from({ length: 23 }, () => ({ userData: {} }));
  for (const body of bodies) ledger.wait(key, 'e1', body);
  assert.equal(ledger.isAdmitted(key, 'e1'), false);
  assert.equal(ledger.noteAdmitted(key, 'e1'), 23);
  assert.ok(bodies.every((body) => body.userData.sfFamilyAdmitted === true));
  assert.equal(ledger.isAdmitted(key, 'e1'), true);
});

test('a new epoch (context loss or run) forgets what had linked', () => {
  const ledger = createBodyFamilyLedger();
  const key = bodyAdmissionFamilyKey(hull());
  ledger.noteAdmitted(key, 'e1');
  assert.equal(ledger.isAdmitted(key, 'e2'), false);
});

test('a body that finished on its own is forgotten by the waiting set', () => {
  const ledger = createBodyFamilyLedger();
  const key = bodyAdmissionFamilyKey(hull());
  const body = { userData: {} };
  ledger.wait(key, 'e1', body);
  ledger.forget(key, 'e1', body);
  assert.equal(ledger.noteAdmitted(key, 'e1'), 0);
});
