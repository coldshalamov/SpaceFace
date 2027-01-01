// Receipt checks only. The two production passes run through the shared pilot workflow.
import assert from 'node:assert/strict';
import test from 'node:test';
import { largeBillsResult, packedScreen } from './helpers/swarmRound17.mjs';

const bill = { loot: 'pd_screen_escort', cls: 'room', by: 'rock', carried: 'bruiser_brawler' };
const paid = { wave: 17, line: 'Paid in large bills.', credits: 85 };
const clear = { wave: 17, runWave: 17, completionKind: 'cohort', admitted: 19, starved: false };
const launch = { tick: 350, core: 71, gen: 2, cargo: ['bruiser_brawler'] };
const hit = { tick: 355, core: 71, gen: 2, launch: 350, cls: 'room', carried: 'bruiser_brawler' };
const row = { alive: true, phase: 'cleanup', ledger: [bill], clear, bonuses: [paid], releases: [launch], downed: [hit] };

test('a direct heavy hull earns the same 85 Scrap as a packed throw but proves no release', () => {
  assert.equal(largeBillsResult(row), null);
  assert.equal(packedScreen(row), true);
  for (const kind of ['bruiser_brawler', 'field_anchor_controller']) {
    const direct = { ...row, ledger: [{ ...bill, by: kind, carried: undefined }] };
    assert.equal(largeBillsResult(direct), null);
    assert.equal(packedScreen(direct), false);
    assert.equal(packedScreen({ ...row, ledger: [{ ...bill, carried: kind }],
      downed: [{ ...hit, carried: kind }], releases: [{ ...launch, cargo: [kind] }] }), true);
  }
});

test('the release, core life, heavy cargo and lethal receipt must agree', () => {
  for (const change of [{ tick: 351 }, { core: 76 }, { gen: 3 }, { cargo: [] }, { cargo: ['field_anchor_controller'] }]) {
    assert.equal(packedScreen({ ...row, releases: [{ ...launch, ...change }] }), false);
  }
  for (const downed of [[], [{ ...hit, cls: 'unowned' }], [{ ...hit, tick: 349 }], [{ ...hit, carried: undefined }]]) {
    assert.equal(packedScreen({ ...row, downed }), false);
  }
});

test('a gun, stray collision, small wreck or wrong victim cannot qualify even with a payment', () => {
  for (const change of [{ cls: 'gun' }, { cls: 'unowned' }, { carried: undefined },
    { carried: 'wasp_swarmer' }, { loot: 'bruiser_brawler' }]) {
    const ledger = [{ ...bill, ...change }];
    assert.equal(largeBillsResult({ ...row, ledger }), 'payment without a qualifying Screen kill');
    assert.equal(largeBillsResult({ ...row, ledger, bonuses: [] }), 'no Screen broken by a heavy hull');
  }
});

test('requires a live finish, a full R17 clear, its ledger and exactly one stock R17 award', () => {
  for (const change of [{ alive: false }, { phase: 'active' }, { ledger: null }, { clear: null }]) {
    assert.ok(largeBillsResult({ ...row, ...change }));
  }
  for (const change of [{ wave: 16 }, { runWave: 16 }, { completionKind: 'duration' }, { starved: true }, { admitted: 0 }]) {
    assert.ok(largeBillsResult({ ...row, clear: { ...clear, ...change } }));
  }
  for (const bonuses of [[], [paid, paid], [{ ...paid, wave: 16 }], [{ ...paid, credits: 84 }], [{ ...paid, line: 'Other' }]]) {
    assert.equal(largeBillsResult({ ...row, bonuses }), 'missing or incorrect payment');
    assert.equal(packedScreen({ ...row, bonuses }), false);
  }
});
