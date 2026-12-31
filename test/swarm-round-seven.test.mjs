// Receipt interpretation only. The production pilot supplies the flight evidence.
import assert from 'node:assert/strict';
import test from 'node:test';
import { longShotsResult } from './helpers/swarmRoundSeven.mjs';

const kill = { loot: 'lancer_sniper', cls: 'room', by: 'rock' };
const payment = { line: 'Fed the sniper a rock.', credits: 35 };
const receipt = { alive: true, phase: 'cleanup', ledger: [kill], bonuses: [payment] };

test('Long Shots needs a rock killing a Lancer in the cleared round, independent of other kills', () => {
  assert.equal(longShotsResult({ ...receipt, ledger: [{ ...kill, cls: 'gun' }, kill] }), null);
  assert.equal(longShotsResult({ ...receipt, phase: 'active' }), 'round not cleared');
  assert.equal(longShotsResult({ ...receipt, alive: false }), 'round not cleared');
  assert.equal(longShotsResult({ ...receipt, ledger: null }), 'missing round facts');
  for (const other of [{ loot: 'wasp_swarmer' }, { cls: 'gun' }, { cls: 'unowned' }, { by: 'missile' }]) {
    const row = { ...receipt, ledger: [{ ...kill, ...other }] };
    assert.equal(longShotsResult(row), 'payment without a qualifying rock kill');
    assert.equal(longShotsResult({ ...row, bonuses: [] }), 'no Lancer killed by a rock');
  }
});

test('Long Shots counts only one correct flourish payment', () => {
  for (const bonuses of [[], [payment, payment], [{ ...payment, credits: 30 }], [{ ...payment, line: 'Swept three mines.' }]]) {
    assert.equal(longShotsResult({ ...receipt, bonuses }), 'missing or incorrect Long Shots payment');
  }
});
