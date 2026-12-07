// The arrival veil: the loader never arms it, and a sector counts as ready only after the
// arrival's fenced touch draw for the same enter epoch.
import { stageLoadSession } from '../src/render/loadSession.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSectorArchetypeBank } from '../src/render/sectorArchetypeBank.js';
import { getLoadSession } from '../src/render/loadSession.js';

const CERES = 'sector_ceres_belt';

function bankWith(loadItem) {
  const bank = createSectorArchetypeBank({
    residency: { pinSectorResidency: () => true, unpinSectorResidency: () => true, releaseOwner: () => {} },
    stackFor: ({ sectorId, mode }) => (mode === 'adventure' && sectorId
      ? [{ tier: 'sector', manifestId: `m:${sectorId}`, files: ['a.glb', 'b.glb'], rows: [{ family: 'enemy-hull', id: 'x', files: ['a.glb', 'b.glb'] }] }]
      : []),
    getPresetId: () => 'medium',
    fileBytesEstimate: 1024,
    warn: () => {},
  });
  return { bank, loadItem };
}

test('loading never touches the shell veil flag', async () => {
  const state = { render: stageLoadSession({ 'holds.sectorShellAdmission': false }) };
  const { bank, loadItem } = bankWith(async () => ({}));
  bank.beginArrival(CERES, 7);
  await bank.loadSector(CERES, { owner: 'arrival', state, loadItem: async () => ({}) }).ready;
  assert.equal(getLoadSession(state.render).holds.sectorShellAdmission, false);
});

test('readiness waits for the touch draw of the same epoch', async () => {
  const state = { render: {} };
  const { bank } = bankWith();
  bank.beginArrival(CERES, 7);
  await bank.loadSector(CERES, { owner: 'arrival', state, loadItem: async () => ({}) }).ready;
  bank.noteTouchDraw(CERES, 6);
  assert.equal(bank.isSectorReady(CERES), false, 'a superseded enter cannot ready this one');
  bank.noteTouchDraw(CERES, 7);
  assert.equal(bank.isSectorReady(CERES), true);
});

test('failed files settle the load, so the arrival gate resolves and the veil can lift on the procedural boundary', async () => {
  const state = { render: {} };
  const { bank } = bankWith();
  bank.beginArrival(CERES, 1);
  const handle = bank.loadSector(CERES, { owner: 'arrival', state, loadItem: async () => { throw new Error('decode failed'); } });
  await handle.ready; // resolves (does not reject, does not hang)
  assert.equal(bank.isSectorReady(CERES), false, 'not ready until the touch draw, but the gate itself has settled');
  bank.noteTouchDraw(CERES, 1);
  assert.equal(bank.isSectorReady(CERES), true, 'a failed file never blocks readiness forever');
});

test('Continue: a menu prefetch survives the loading-mode reset and is not decoded twice', async () => {
  const state = { render: {} };
  const { bank } = bankWith();
  let decoded = 0;
  const loadItem = async () => { decoded++; return {}; };
  await bank.loadSector(CERES, { owner: 'continue', state, loadItem }).ready;
  const first = decoded;
  assert.ok(first > 0);
  bank.releaseAll('loading-sector-reset');
  assert.equal(bank.leaseTable().continue ?? null, null);
  await bank.loadSector(CERES, { owner: 'arrival', state, loadItem }).ready;
  assert.equal(decoded, first, 'the files stay cached through the reset; the restore decodes nothing again');
});
